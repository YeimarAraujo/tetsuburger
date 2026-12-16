"use server";

import { revalidatePath } from "next/cache";
import { checkStaff } from "@/features/auth/guard";
import { bogotaToday } from "@/lib/bogota";
import { createClient } from "@/lib/supabase/server";
import { kitchenPeriodSchema, periodKey } from "./kitchen-period";

export async function saveKitchenPeriod(input: unknown, version: string | null) {
  const staff = await checkStaff();
  if (!staff.ok || !staff.userId) return { error: staff.error ?? "Acceso denegado." };
  const parsed = kitchenPeriodSchema.safeParse(input);
  if (!parsed.success || parsed.data.to > bogotaToday()) return { error: "Verifica los importes y las fechas del período." };
  const db = await createClient();
  const { from, to } = parsed.data;
  if (parsed.data.automatic) {
    const { readPages } = await import("./queries");
    const { purchaseFields, summarizePurchases, netPurchases } = await import("./purchases");
    const rows = await readPages((start, end) => db.from("production_records").select(purchaseFields)
      .gte("record_date", from).lte("record_date", to).order("id").range(start, end));
    if (netPurchases(summarizePurchases(rows).food, parsed.data.adjustment ?? 0) !== parsed.data.purchases)
      return { error: "Las compras cambiaron. Actualiza el período antes de guardar." };
  }
  const key = periodKey(from, to);
  const row = { value: parsed.data, is_public: false, updated_by: staff.userId };
  // Evita sobrescribir el trabajo de otro operador desde una pestaña antigua.
  const query = version === null
    ? db.from("settings").insert({ ...row, key })
    : db.from("settings").update(row).eq("key", key).eq("updated_at", version).eq("is_public", false);
  const { data, error } = await query.select("updated_at").maybeSingle();
  if (error?.code === "23505" || (!error && !data)) {
    return { error: "El período cambió en otra sesión. Recarga para revisar la última versión." };
  }
  if (error || !data) return { error: "No se pudo guardar en Supabase. Intenta de nuevo." };
  revalidatePath("/admin/finanzas");
  revalidatePath("/admin/inventario");
  return { version: data.updated_at as string };
}
