import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkStaff } from "@/features/auth/guard";
import {
  driverRoute,
  DriverApiError,
  parseBody,
  requireDriver,
} from "@/features/delivery/driver-api";
import { type LabState, logLab, transition } from "@/features/delivery/lab";
import { sendLabAlert } from "@/features/delivery/delivery-push";
import { streetRoute } from "@/features/delivery/street-route";
import { rateLimit } from "@/lib/rate-limit";
import { appleWebPattern, iosModes, iosLabel } from "@/features/delivery/ios-alerts";
import { pushConfig } from "@/features/delivery/push-config";

const point = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
const schema = z.object({
  role: z.enum(["admin", "guest", "driver"]),
  action: z.enum([
    "create",
    "resume",
    "join",
    "read",
    "end",
    "leave",
    "order",
    "next",
    "assign",
    "offer",
    "accept",
    "depart",
    "deliver",
    "cancel",
    "ping",
    "ack",
    "seen",
    "gps",
    "off",
    "route",
    "sound",
    "denied",
    "reconnect",
  ]),
  code: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  lab: z.uuid().optional(),
  invitation: z.uuid().optional(),
  target: z.uuid().optional(),
  device: z.uuid().optional(),
  pushStatus: z.enum(["pending", "denied", "registration-error", "missing-config", "registered", ...iosModes]).optional(),
  job: z.uuid().optional(),
  rev: z.number().int().optional(),
  notice: z.uuid().optional(),
  product: z.uuid().optional(),
  qty: z.number().int().min(1).max(20).default(1),
  address: z.string().trim().max(120).default("Destino de prueba"),
  point: point.optional(),
  accuracy: z.number().min(0).max(65).optional(),
  at: z.iso.datetime({ offset: true }).optional(),
});
function fail(message = "Sesión no disponible.", status = 403): never {
  throw new DriverApiError(status, "LAB", message);
}
export const POST = driverRoute(async (request) => {
  if (!request.headers.get("content-type")?.includes("application/json"))
    fail();
  const b = await parseBody(request, schema),
    a = b.action,
    admin = b.role === "admin",
    driver = b.role === "driver";
  const db = createAdminClient(),
    ctx = driver ? await requireDriver(request) : null;
  const staff = admin ? await checkStaff() : null;
  if (admin && !staff?.userId) fail();
  const me = ctx?.courier.id;
  async function limit(key: string, max: number) {
    if (
      !(
        await rateLimit(
          "dispatch-lab:" + key,
          { windowMs: 60000, max },
          { failClosed: true },
        )
      ).allowed
    )
      fail("Espera un momento para reintentar.", 429);
  }
  if (a === "join" && me) await limit("join:" + me, 12);
  if (a === "join" && me && iosLabel(b.pushStatus) && pushConfig().web) {
    const web = await db.from("delivery_devices").select("id").eq("courier_id", me)
      .like("token", appleWebPattern).order("updated_at",{ascending:false}).limit(1).maybeSingle();
    if(web.data) {
      b.device=web.data.id;
      b.pushStatus="ios-pwa";
    }
  }
  if (a === "create" && staff?.userId) {
    await limit("new:" + staff.userId, 5);
    await db
      .from("dispatch_labs")
      .delete()
      .eq("owner_id", staff.userId)
      .lte("expires_at", new Date().toISOString());
    const { error } = await db
      .from("dispatch_labs")
      .insert({
        owner_id: staff.userId,
        code: String(randomInt(100000, 1000000)),
      });
    if (error && error.code !== "23505") throw error;
  }
  for (let retry = 0; retry < 5; retry++) {
    const q = db
      .from("dispatch_labs")
      .select("*")
      .gt("expires_at", new Date().toISOString());
    if (admin) q.eq("owner_id", staff!.userId);
    else if (driver && b.code) q.eq("code", b.code);
    else if (b.role === "guest" && b.invitation)
      q.eq("invitation", b.invitation);
    else fail();
    if (b.lab) q.eq("id", b.lab);
    else if (!["join", "resume", "create", "ack"].includes(a)) fail();
    const { data: row, error } = await q.maybeSingle();
    if (error) throw error;
    if (!row) {
      if (a === "resume" && admin) return null;
      fail("Código inválido o sesión finalizada.", 410);
    }
    const state = row.state as LabState;
    const member = me ? state.drivers[me] : undefined;
    if (a === "join" && me && b.device) {
      const verified = await db
        .from("delivery_devices")
        .select("id")
        .eq("id", b.device)
        .eq("courier_id", me)
        .maybeSingle();
      if (!verified.data)
        fail("Activa de nuevo las notificaciones del dispositivo.", 409);
    }
    if (driver && a !== "join" && (!member || member.uid !== ctx?.userId))
      fail();
    const job = state.jobs.find((j) => j.id === b.job);
    const actor = me ?? b.role;
    const who = ctx?.courier.name ?? (admin ? "Administrador" : "Cliente");
    const positions = () =>
      db
        .from("dispatch_lab_positions")
        .select("driver,point,captured_at")
        .eq("lab", row.id);
    if (a === "end" && admin) {
      const gone = await db
        .from("dispatch_labs")
        .delete()
        .eq("id", row.id)
        .eq("owner_id", staff!.userId);
      if (gone.error) throw gone.error;
      return { ended: true };
    }
    if (a === "gps" && me && b.at && b.point && b.accuracy != null) {
      const fix = await db.rpc("save_lab_position", {
        p_lab: row.id,
        p_driver: me,
        p_point: { ...b.point, accuracy: b.accuracy },
        p_at: b.at,
      });
      if (fix.error) throw fix.error;
      return { recorded: fix.data };
    }
    if (a === "route" && job?.driver && (admin || me === job.driver)) {
      const fix = await positions()
        .eq("driver", job.driver)
        .gt("captured_at", new Date(Date.now() - 90000).toISOString())
        .maybeSingle();
      if (!fix.data) fail("Activa un GPS reciente en el teléfono.", 409);
      await limit("route:" + row.id + ":" + job.id, 6);
      return streetRoute(fix.data.point, job.destination).catch(() =>
        fail("No se pudo calcular la ruta.", 503),
      );
    }
    let alert: string | undefined,
      changed = true;
    if (["resume", "read", "create"].includes(a)) changed = false;
    else if (a === "join" && me && ctx) {
      state.drivers[me] = {
        ...member,
        name: who,
        uid: ctx.userId,
        device: b.device,
        alerts: !!b.device,
        pushStatus: iosLabel(b.pushStatus) ? b.pushStatus : b.device ? "registered" : b.pushStatus,
        joined: new Date().toISOString(),
      };
      logLab(state, who + " · conectado");
    } else if (a === "join" && b.role === "guest") {
      changed = !state.guest;
      state.guest = true;
      if (changed) logLab(state, "Cliente conectado");
    } else if (a === "leave" && me) {
      delete state.drivers[me];
      for (const j of state.jobs)
        if (j.driver === me && !["Entregado", "Cancelado"].includes(j.stage)) {
          j.stage = "Listo";
          delete j.driver;
          delete j.notice;
          j.rev++;
        }
      logLab(state, who + " salió");
    } else if (a === "order" && !driver && b.product && b.point) {
      if (state.jobs.length >= 30)
        fail("Máximo de 30 ensayos por sesión.", 409);
      const product = await db
        .from("products")
        .select("id,name,price")
        .eq("id", b.product)
        .eq("is_active", true)
        .maybeSingle();
      if (!product.data) fail("Producto no disponible.", 422);
      const number = state.jobs.length + 1;
      state.jobs.unshift({
        id: randomUUID(),
        created: new Date().toISOString(),
        number,
        name: product.data.name,
        price: product.data.price,
        qty: b.qty,
        destination: b.point,
        address: b.address,
        stage: "Pendiente",
        rev: 0,
      });
      logLab(state, who + " · PRUEBA-" + number + " creado");
    } else if (a === "ping" && admin && b.target && state.drivers[b.target])
      alert = b.target;
    else if (a === "ack" && member && b.notice) {
      changed = member.notice === b.notice && member.ack !== b.notice;
      if (changed) {
        member.ack = b.notice;
        logLab(state, who + " · push recibido en el dispositivo");
      }
    } else if (a === "seen" && member && job && me === job.driver) {
      changed = !job.received;
      if (changed) {
        job.received = true;
        logLab(state, who + " · recibió PRUEBA-" + job.number);
      }
    } else if (
      member &&
      me &&
      ["off", "denied", "sound", "reconnect"].includes(a)
    ) {
      if (a === "off" || a === "denied") {
        const removed = await db
          .from("dispatch_lab_positions")
          .delete()
          .eq("lab", row.id)
          .eq("driver", me);
        if (removed.error) throw removed.error;
        member.gps = a === "off" ? "Detenido" : "Sin permiso o señal";
      }
      if (a === "sound") member.sound = "Confirmado";
      logLab(
        state,
        who +
          " · " +
          (a === "sound"
            ? "sonido confirmado"
            : a === "reconnect"
              ? "conexión comprobada"
              : member.gps),
      );
    } else if (
      job &&
      b.rev !== undefined &&
      (!b.target || state.drivers[b.target]) &&
      transition(job, a, b.rev, actor, b.target)
    ) {
      logLab(
        state,
        who +
          " · PRUEBA-" +
          job.number +
          " · " +
          job.stage +
          (job.driver ? " · " + state.drivers[job.driver]?.name : ""),
      );
      if (a === "assign") alert = job.driver;
    } else
      fail("El pedido cambió o la acción no está permitida. Actualiza.", 409);
    let notice: string | undefined;
    if (alert) {
      await limit("push:" + row.id + ":" + alert, 10);
      notice = randomUUID();
      state.drivers[alert].notice = notice;
      state.drivers[alert].queuedNotice = notice;
      state.drivers[alert].noticeJob = a==="assign"?job?.id:undefined;
      if (job && a === "assign") job.notice = notice;
      logLab(state, "Aviso solicitado · " + state.drivers[alert].name);
    }
    if (changed) {
      const update = await db
        .from("dispatch_labs")
        .update({ state, version: row.version + 1 })
        .eq("id", row.id)
        .eq("version", row.version)
        .gt("expires_at", new Date().toISOString())
        .select("id")
        .maybeSingle();
      if (update.error) throw update.error;
      if (!update.data) continue;
      row.version++;
    }
    if (alert && notice) {
      const d = state.drivers[alert];
      const status = d.device
        ? await sendLabAlert(alert, d.device, row.code, notice)
        : iosLabel(d.pushStatus) ?? (d.pushStatus === "missing-config"
          ? "Permiso concedido · Falta configurar Firebase en la APK"
          : d.pushStatus === "denied"
            ? "Avisos desactivados en el dispositivo"
            : d.pushStatus === "registration-error"
              ? "Error al registrar el teléfono · Reintenta desde la app"
              : "Activa los avisos en el teléfono de prueba");
      for (let n = 0; n < 4; n++) {
        const fresh = await db
          .from("dispatch_labs")
          .select("state,version")
          .eq("id", row.id)
          .maybeSingle();
        if (!fresh.data) break;
        const latest = fresh.data.state as LabState;
        logLab(latest, d.name + " · " + status);
        const recorded = await db
          .from("dispatch_labs")
          .update({ state: latest, version: fresh.data.version + 1 })
          .eq("id", row.id)
          .eq("version", fresh.data.version)
          .select("id")
          .maybeSingle();
        if (recorded.data) {
          state.events = latest.events;
          break;
        }
      }
    }
    if (a === "leave") return { ended: true };
    const fixes =
      admin || me
        ? await (me ? positions().eq("driver", me) : positions())
        : null;
    if (fixes?.error) throw fixes.error;
    return {
      id: row.id,
      code: row.code,
      version: row.version,
      expires: row.expires_at,
      invitation: admin ? row.invitation : undefined,
      me,
      positions: fixes?.data ?? [],
      guest: state.guest,
      events: admin ? state.events : [],
      drivers: Object.fromEntries(
        Object.entries(state.drivers)
          .filter(([id]) => admin || id === me)
          .map(([id, d]) => [
            id,
            {
              name: d.name,
              joined: d.joined,
              alerts: d.alerts,
              pushStatus: d.pushStatus,
              ack: d.ack,
              notice: d.notice,
              sound: d.sound,
              gps: d.gps,
            },
          ]),
      ),
      jobs: state.jobs.filter(
        (j) => !driver || j.stage === "Listo" || j.driver === me,
      ),
    };
  }
  fail("Hay cambios simultáneos. Vuelve a intentar.", 409);
});
