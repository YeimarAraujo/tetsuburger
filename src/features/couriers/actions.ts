"use server";

import {wakeDispatcher} from "@/features/delivery/dispatch-push";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkStaff } from "@/features/auth/guard";
import { bogotaToday } from "@/lib/bogota";
import { createAdminClient } from "@/lib/supabase/admin";

const money = z.coerce.number().nonnegative().max(9999999999.99).multipleOf(0.01);

export async function setDeliveryOffer(input: unknown) {
  const staff = await checkStaff();
  if (!staff.ok) return { error: staff.error };
  const parsed = z.object({ order: z.uuid(), open: z.boolean() }).safeParse(input);
  if (!parsed.success) return { error: "Revisa el pedido." };
  const { error } = await createAdminClient().rpc("publish_delivery_offer", {
    p_order: parsed.data.order, p_open: parsed.data.open,
  });
  if (error) return { error: "Verifica que el pedido esté listo, sin asignar y con tarifa confirmada." };
  wakeDispatcher();
  revalidatePath("/admin/pedidos");
  return {};
}

export async function setDriverDispatch(enabled: boolean) {
  if (!(await checkStaff(true)).ok || typeof enabled !== "boolean") return { error: "No autorizado." };
  const { error } = await createAdminClient().from("settings").upsert([
    ...(enabled ? [{ key: "delivery_module_enabled", value: true, is_public: true }] : []),
    { key: "delivery_driver_app_enabled", value: enabled, is_public: false },
  ]);
  if (error) return { error: "No se pudo actualizar el despacho." };
  revalidatePath("/admin/domiciliarios");
  revalidatePath("/admin/pedidos");
  return {};
}

export async function prepareCourierSettlements(date: string) {
  const staff = await checkStaff();
  if (!staff.ok) return { error: staff.error ?? "No autorizado." };

  const day = new Date(`${date}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(day.getTime()) ||
      day.toISOString().slice(0, 10) !== date || date > bogotaToday()) {
    return { error: "Escoge una fecha válida." };
  }
  const { error } = await createAdminClient().rpc("prepare_courier_settlements", { p_day: date });
  if (error) {
    console.error("No se pudieron generar las liquidaciones de domiciliarios", { code: error.code });
    return { error: "No se pudieron generar las liquidaciones." };
  }
  revalidatePath("/admin/domiciliarios");
  return {};
}

export async function saveCourier(input: unknown) {
  const staff = await checkStaff(true);
  if (!staff.ok) return { error: staff.error };
  const parsed = z.object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(80),
    phone: z.string().trim().max(35),
    active: z.boolean(),
    authUserId: z.union([z.uuid(), z.literal("")]).optional(),
    expectedAuthUserId: z.uuid().nullable().optional(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Revisa el nombre y el teléfono." };
  const { id, authUserId, expectedAuthUserId, ...fields } = parsed.data;
  const db = createAdminClient();
  if (authUserId) {
    const [account, profile] = await Promise.all([
      db.auth.admin.getUserById(authUserId),
      db.from("profiles").select("id").eq("id", authUserId).maybeSingle(),
    ]);
    if (!account.data?.user || account.error || profile.error || profile.data)
      return { error: "Usa el ID de una cuenta de reparto sin acceso al panel." };
  }
  const courier = { ...fields, ...(authUserId === undefined ? {} : { auth_user_id: authUserId || null }) };
  const table = db.from("couriers");
  const mutation = id ? table.update(courier).eq("id", id) : table.insert(courier);
  if (id && authUserId !== undefined && expectedAuthUserId !== undefined) {
    if (expectedAuthUserId === null) mutation.is("auth_user_id", null);
    else mutation.eq("auth_user_id", expectedAuthUserId);
  }
  const { data, error } = await mutation.select("id").maybeSingle();
  if (error || !data) {
    if (!error && id && authUserId !== undefined) return { error: "La cuenta vinculada cambió. Cierra y vuelve a abrir los datos del domiciliario." };
    console.error("No se pudo guardar el domiciliario", { code: error?.code });
    return { error: "No se pudo guardar el domiciliario. Intenta de nuevo." };
  }
  revalidatePath("/admin/domiciliarios");
  revalidatePath("/admin/pedidos");
  return {};
}

export async function createCourierAccount(input: unknown) {
  const staff = await checkStaff(true);
  if (!staff.ok) return { error: staff.error ?? "Esta acción requiere permisos de administrador." };
  const parsed = z.object({
    courierId: z.uuid().optional(),
    registration: z.object({
      name: z.string().trim().min(1).max(80),
      phone: z.string().trim().max(35),
    }).optional(),
    email: z.email().max(254),
    password: z.string().min(10).refine((value) => value.trim().length >= 10 && new TextEncoder().encode(value).length <= 72),
  }).refine(({ courierId, registration }) => Boolean(courierId) !== Boolean(registration)).safeParse(input);
  if (!parsed.success) return { error: "Revisa los datos. La contraseña debe tener al menos 10 caracteres." };

  const { courierId, registration, email, password } = parsed.data;
  const db = createAdminClient();
  const ready = await db.rpc("courier_account_ready", { p_courier: courierId ?? null });
  if (ready.error) return { error: "El alta de cuentas no está disponible. Verifica que la migración 0052 esté aplicada." };
  if (ready.data !== true) return { error: "El domiciliario debe estar activo y sin una cuenta vinculada." };

  const { data, error } = await db.auth.admin.createUser({
    email: email.toLowerCase(),
    password,
    email_confirm: true,
    app_metadata: {
      tetsu_new_courier_id: courierId ?? crypto.randomUUID(),
      tetsu_register_courier: Boolean(registration),
    },
    ...(registration ? {
      user_metadata: { tetsu_courier_name: registration.name, tetsu_courier_phone: registration.phone },
    } : {}),
  });
  if (error || !data.user) {
    if (error?.code === "email_exists" || error?.code === "user_already_exists") {
      return { error: "Este correo ya tiene una cuenta. Puedes vincularla desde Editar domiciliario si es una cuenta de reparto." };
    }
    if (error?.code === "weak_password") {
      return { error: "La contraseña no cumple los requisitos de seguridad de Supabase." };
    }
    console.error("No se pudo crear la cuenta de reparto", { code: error?.code });
    return { error: "No se pudo crear la cuenta. Actualiza el directorio antes de volver a intentar." };
  }

  revalidatePath("/admin/domiciliarios");
  return {};
}

export async function assignCourier(input: unknown) {
  const staff = await checkStaff();
  if (!staff.ok) return { error: staff.error };
  const parsed = z.object({
    order: z.string().uuid(),
    courier: z.union([z.string().uuid(), z.literal("external")]),
    provider: z.string().trim().min(1).max(100).optional(),
    externalCost: money.optional(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Revisa el domiciliario seleccionado." };
  const { order, courier, provider, externalCost } = parsed.data;
  const external = courier === "external";
  if (external && (!provider || externalCost === undefined)) return { error: "Registra el proveedor externo y su costo." };
  const db = createAdminClient();
  const { error } = external
    ? await db.rpc("assign_external_delivery", { p_order: order, p_provider: provider, p_cost: externalCost, p_actor: staff.userId })
    : await db.rpc("assign_courier", { p_order: order, p_courier: courier, p_external: false, p_actor: staff.userId });
  if (error) return { error: error.code === "P0001" ? error.message : "No se pudo asignar el domiciliario." };
  wakeDispatcher();
  revalidatePath("/admin/pedidos");
  revalidatePath("/admin/domiciliarios");
  return {};
}

export async function recordCourierTransaction(input: unknown) {
  const staff = await checkStaff();
  if (!staff.ok) return { error: staff.error };
  const parsed = z.object({
    id: z.string().uuid(),
    settlement: z.string().uuid(),
    kind: z.enum(["PAGO", "RENDICION", "COMPENSACION"]),
    amount: money.refine((value) => value > 0),
    method: z.enum(["EFECTIVO", "TRANSFERENCIA"]),
    pocket: z.enum(["GANANCIA", "COMPRAS"]),
  }).safeParse(input);
  if (!parsed.success) return { error: "Revisa el monto y el medio del movimiento." };
  const { id, settlement, kind, amount, method, pocket } = parsed.data;
  const { error } = await createAdminClient().rpc("record_courier_transaction", {
    p_id: id, p_settlement: settlement, p_kind: kind, p_amount: amount,
    p_method: kind === "PAGO" ? method : "EFECTIVO", p_pocket: pocket,
    p_actor: staff.userId,
  });
  if (error) return { error: error.code === "P0001" ? error.message : "No se pudo registrar el movimiento." };
  for (const path of ["/admin/domiciliarios", "/admin/cierres", "/admin/caja", "/admin/gastos", "/admin/finanzas", "/admin"]) {
    revalidatePath(path);
  }
  return {};
}
