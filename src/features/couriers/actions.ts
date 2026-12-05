"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkStaff } from "@/features/auth/guard";
import { createAdminClient } from "@/lib/supabase/admin";

const money = z.coerce.number().nonnegative().max(9999999999.99).multipleOf(0.01);

export async function saveCourier(input: unknown) {
  const staff = await checkStaff(true);
  if (!staff.ok) return { error: staff.error };
  const parsed = z.object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(80),
    phone: z.string().trim().max(35),
    active: z.boolean(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Revisa el nombre y el teléfono." };
  const { id, ...courier } = parsed.data;
  const table = createAdminClient().from("couriers");
  const { data, error } = await (id ? table.update(courier).eq("id", id) : table.insert(courier))
    .select("id").single();
  if (error || !data) return { error: "No se pudo guardar el domiciliario. Verifica la migración 0042." };
  revalidatePath("/admin/domiciliarios");
  revalidatePath("/admin/pedidos");
  return {};
}

export async function assignCourier(input: unknown) {
  const staff = await checkStaff();
  if (!staff.ok) return { error: staff.error };
  const parsed = z.object({
    order: z.string().uuid(),
    courier: z.union([z.string().uuid(), z.literal("external")]),
  }).safeParse(input);
  if (!parsed.success) return { error: "Revisa el domiciliario seleccionado." };
  const { order, courier } = parsed.data;
  const external = courier === "external";
  const { error } = await createAdminClient().rpc("assign_courier", {
    p_order: order, p_courier: external ? null : courier, p_external: external,
    p_actor: staff.userId,
  });
  if (error) return { error: error.code === "P0001" ? error.message : "No se pudo asignar el domiciliario." };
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
