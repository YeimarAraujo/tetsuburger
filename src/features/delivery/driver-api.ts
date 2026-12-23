import "server-only";
import {contact,duration,type Phase} from "./logistics";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";

export class DriverApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export function driverRoute<Args extends unknown[]>(handler: (request: Request, ...args: Args) => Promise<unknown>) {
  return async (request: Request, ...args: Args) => {
    const requestId = crypto.randomUUID();
    const headers = { "Cache-Control": "private, no-store" };
    try {
      const data = await handler(request, ...args);
      return Response.json({ success: true, data, requestId }, { headers });
    } catch (error) {
      if (error instanceof DriverApiError) {
        return Response.json({ success: false, error: { code: error.code, message: error.message }, requestId },
          { status: error.status, headers });
      }
      console.error("Error en API de reparto", { requestId });
      return Response.json({ success: false, error: { code: "INTERNAL_ERROR", message: "Ocurrió un error. Intenta de nuevo." }, requestId },
        { status: 500, headers });
    }
  };
}

export async function parseBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new DriverApiError(400, "INVALID_INPUT", "Revisa los datos enviados.");
  return parsed.data;
}

export async function requireDriver(request: Request) {
  const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token || token.length > 8192) throw new DriverApiError(401, "UNAUTHENTICATED", "Inicia sesión.");

  const { data: { user }, error: sessionError } = await createPublicClient().auth.getUser(token);
  if (sessionError || !user) throw new DriverApiError(401, "UNAUTHENTICATED", "La sesión expiró.");

  const db = createAdminClient();
  const [driver, staff, dispatch] = await Promise.all([
    db.from("couriers").select("id,name,available").eq("auth_user_id", user.id).eq("active", true).maybeSingle(),
    db.from("profiles").select("id").eq("id", user.id).maybeSingle(),
    db.rpc("delivery_dispatch_enabled"),
  ]);
  if (driver.error || staff.error || dispatch.error) throw driver.error ?? staff.error ?? dispatch.error;
  if (!driver.data || staff.data) throw new DriverApiError(403, "DRIVER_NOT_PERMITTED", "La cuenta no está habilitada para reparto.");
  return { db, courier: driver.data as { id: string; name: string; available: boolean }, userId: user.id, dispatchEnabled: dispatch.data === true };
}

export async function listDriverDeliveries(request: Request, status: "OFFERED" | "ASSIGNED" | "COMPLETED",context?:Awaited<ReturnType<typeof requireDriver>>) {
  const { db, courier, dispatchEnabled } = context??await requireDriver(request);
  if (status === "OFFERED" && (!dispatchEnabled || !courier.available)) return [];
  const orderFields = status === "ASSIGNED"
    ? "status,order_number,delivery_fee,delivery_subsidy,delivered_at,driver_handoff_at,customer_address,customer_name,customer_phone,payment_method,total,cash_amount,transfer_amount,items:order_items(quantity,product_name)"
    : "status,order_number,delivery_fee,delivery_subsidy,delivered_at,driver_handoff_at,customer_address,payment_method";
  const query = db.from("delivery_assignments")
    .select(`id,order_id,version,status,mode,received_at,accepted_at,departed_at,handed_at,orders!inner(${orderFields})`)
    .in("status",status==="COMPLETED"?["ASSIGNED","COMPLETED"]:[status])
    .order("updated_at", { ascending: false })
    .limit(50);
  if(status==="ASSIGNED")query.is("orders.driver_handoff_at",null);
  if(status==="COMPLETED")query.or("status.eq.ENTREGADO,driver_handoff_at.not.is.null",{referencedTable:"orders"});
  if (status !== "OFFERED") query.eq("courier_id", courier.id);
  const { data, error } = await query;
  if (error) throw error;
  type Job = Phase & {
    id: string; order_id: string; version: number; status: string; mode: string;
    orders: {
      status: string; order_number: number; delivery_fee: number; delivery_subsidy: number | null;
      driver_handoff_at:string|null; delivered_at: string | null; customer_address?: string; customer_name?: string; customer_phone?: string;
      payment_method?: string;
      items?:{quantity:number;product_name:string}[]; transfer_amount?:number|null;total?: number;
      cash_amount?: number | null;
    };
  };
  const jobs = data as unknown as Job[];
  if (status === "ASSIGNED") {
    jobs.sort((left, right) => Number(right.orders.status === "EN_CAMINO") - Number(left.orders.status === "EN_CAMINO"));
  }
  if (jobs.length === 0) return [];
  const zones = await db.from("delivery_quotes").select("order_id,latitude,longitude, delivery_zones(name)")
    .in("order_id", jobs.map((job) => job.order_id));
  if (zones.error) throw zones.error;
  const points=new Map((zones.data??[]).map(({order_id,latitude,longitude})=>[order_id,latitude!=null&&longitude!=null?{latitude,longitude}:undefined] as const));
  const neighborhood = new Map((zones.data as unknown as { order_id: string; delivery_zones: { name: string } | null }[])
    .map((quote) => [quote.order_id, quote.delivery_zones?.name ?? null]));
  return jobs.map(({ orders: order, order_id, ...job }) => ({
    ...job,
    duration_seconds:duration(job),
    order_status: order.status,
    order_number: order.order_number,
    rate: Number(order.delivery_fee) + Number(order.delivery_subsidy ?? 0),
    neighborhood: neighborhood.get(order_id) ?? order.customer_address?.split(", Barrio: ").at(1)?.trim().slice(0,90) ?? null,
    delivered_at: order.driver_handoff_at??order.delivered_at,
    ...(status==="COMPLETED"?{pending_cash:order.status!=="ENTREGADO",payment_method:order.payment_method}:{}),
    ...(status === "ASSIGNED" ? {
      items:order.items??[],total:order.total,transfer_amount:order.transfer_amount,
      destination:points.get(order_id),contact:contact(order.customer_phone,order.customer_name??"",courier.name),
      address: order.customer_address, customer_name: order.customer_name, customer_phone: order.customer_phone,
      payment_method: order.payment_method,
      cash_to_collect: order.payment_method === "TRANSFERENCIA" ? 0
        : order.payment_method === "EFECTIVO" ? Number(order.total)
        : order.cash_amount == null ? null : Number(order.cash_amount),
    } : {}),
  }));
}

export async function changeDriverDelivery(request: Request, id: string, complete: boolean) {
  const { db, userId } = await requireDriver(request);
  if (!z.uuid().safeParse(id).success) throw new DriverApiError(400, "INVALID_INPUT", "Entrega inválida.");
  const { version } = await parseBody(request, z.object({ version: z.number().int().positive().max(2147483647) }));
  const { error } = await db.rpc("driver_change_delivery", {
    p_assignment: id, p_actor: userId, p_version: version, p_complete: complete,
  });
  if (!error) return { id };
  switch (error.message) {
    case "DELIVERY_ALREADY_ASSIGNED":
      throw new DriverApiError(409, error.message, "Otro domiciliario ya aceptó este pedido.");
    case "CASH_REQUIRES_STAFF":
      throw new DriverApiError(409, error.message, "El negocio debe confirmar el efectivo de esta entrega.");
    case "DELIVERY_UNAVAILABLE":
      throw new DriverApiError(409, error.message, "El estado de la entrega cambió. Actualiza la lista.");
    case "DRIVER_NOT_PERMITTED":
      throw new DriverApiError(403, error.message, "La cuenta no está habilitada para reparto.");
    default:
      throw error;
  }
}
