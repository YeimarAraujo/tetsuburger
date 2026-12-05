"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkStaff } from "@/features/auth/guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { ratePlanSchema, zoneModeSchema } from "./pricing";

const name = z.string().trim().min(1).max(100);
const optionalId = z.string().uuid().optional();
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const kitchenSchema = z.object({
  kitchen_name: name,
  kitchen_city: name,
  kitchen_department: name,
  kitchen_latitude: latitude,
  kitchen_longitude: longitude,
});
const zoneSchema = z.object({
  id: optionalId, name, mode: zoneModeSchema,
  amount: z.number().int().min(0).max(1_000_000),
  latitude: latitude.nullable(),
  longitude: longitude.nullable(),
  radius_meters: z.number().int().min(1).max(20000).nullable(),
  active: z.boolean(),
}).refine((zone) => {
  const coverage = [zone.latitude, zone.longitude, zone.radius_meters];
  return (coverage.every((value) => value === null) || coverage.every((value) => value !== null))
    && (zone.mode === "FIXED" ? zone.amount > 0 : zone.mode === "SURCHARGE" || zone.amount === 0);
}, "Completa los datos de cobertura y verifica el valor del barrio.");

function refreshPricing() {
  revalidatePath("/admin/domiciliarios/tarifas");
  revalidatePath("/admin/domiciliarios");
  revalidatePath("/checkout");
}

export async function saveRatePlan(input: unknown) {
  const staff = await checkStaff(true);
  if (!staff.ok) return { error: staff.error };
  const kitchen = kitchenSchema.safeParse(input);
  const plan = ratePlanSchema.safeParse(input);
  if (!kitchen.success) return { error: "Revisa los datos y las coordenadas de la cocina." };
  if (!plan.success) return { error: plan.error.issues[0].message };
  const { error } = await createAdminClient().rpc("activate_delivery_rate_plan", {
    p_plan: { ...kitchen.data, ...plan.data },
  });
  if (error) return { error: "No se pudo guardar el plan de tarifas." };
  refreshPricing();
  return {};
}

export async function setDynamicPricing(enabled: boolean) {
  const staff = await checkStaff(true);
  if (!staff.ok) return { error: staff.error };
  if (typeof enabled !== "boolean") return { error: "Configuración inválida." };
  const db = createAdminClient();
  if (enabled) {
    const [{ data: plan, error: planError }, { data: module, error: moduleError }] = await Promise.all([
      db.from("delivery_rate_plans").select("id").eq("active", true).maybeSingle(),
      db.from("settings").select("value").eq("key", "delivery_module_enabled").maybeSingle(),
    ]);
    if (planError || moduleError || !plan) return { error: "Guarda primero la ubicación de la cocina y el plan de tarifas." };
    if (module?.value !== true) return { error: "Activa primero el módulo de domicilios." };
  }
  const { error } = await db.from("settings").update({ value: enabled, updated_by: staff.userId })
    .eq("key", "delivery_dynamic_pricing_enabled");
  if (error) return { error: "No se pudo cambiar la cotización web." };
  refreshPricing();
  return {};
}

export async function saveDeliveryZone(input: unknown) {
  const staff = await checkStaff(true);
  if (!staff.ok) return { error: staff.error };
  const zone = zoneSchema.safeParse(input);
  if (!zone.success) return { error: zone.error.issues[0].message };
  const { id, ...changes } = zone.data;
  const zones = createAdminClient().from("delivery_zones");
  const { error } = await (id ? zones.update(changes).eq("id", id) : zones.insert(changes));
  if (error) return { error: "No se pudo guardar el barrio. Comprueba que el nombre sea único." };
  refreshPricing();
  return {};
}
