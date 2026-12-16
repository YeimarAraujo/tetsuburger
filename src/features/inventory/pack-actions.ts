"use server";
import { revalidatePath } from "next/cache";
import { checkStaff } from "@/features/auth/guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { profileSchema } from "./packs";
import { conversion } from "./control";
export async function savePacks(input: unknown) {
  const staff = await checkStaff();
  if (!staff.ok || !staff.userId) return { error: "Acceso restringido." };
  const result = profileSchema.safeParse(input);
  if (!result.success)
    return {
      error:
        "Revisa nombres, presentaciones repetidas, contenido (hasta 3 decimales) y cobertura de 1 a 60 días.",
    };
  const { inventory_item_id, revision, packs, coverage_days } = result.data;
  const db = createAdminClient();
  const { data: item } = await db
    .from("inventory_items")
    .select("unit")
    .eq("id", inventory_item_id)
    .eq("is_active", true)
    .maybeSingle();
  if (!item) return { error: "Insumo no disponible." };
  for (const p of packs) {
    const standard = conversion(p.name.toLowerCase(), item.unit);
    if (standard != null && standard !== p.factor)
      return {
        error:
          "Usa un nombre distinto de la unidad estándar o revisa su equivalencia.",
      };
    if (
      ["unidad", "lonja", "tira"].includes(item.unit) &&
      !Number.isInteger(p.factor)
    )
      return { error: "El contenido de esta presentación debe ser entero." };
  }
  const payload = {
    packs,
    coverage_days,
    updated_by: staff.userId,
    revision: crypto.randomUUID(),
    updated_at: new Date().toISOString(),
  };
  const table = db.from("inventory_pack_profiles");
  const { data, error } = await (
    revision
      ? table
          .update(payload)
          .eq("inventory_item_id", inventory_item_id)
          .eq("revision", revision)
      : table.insert({ ...payload, inventory_item_id })
  )
    .select("revision")
    .maybeSingle();
  if (error || !data)
    return {
      error:
        "No se guardó. Actualiza la ficha para comprobar si alguien la modificó.",
    };
  revalidatePath("/admin/inventario");
  revalidatePath("/admin/produccion");
  return { revision: payload.revision };
}
