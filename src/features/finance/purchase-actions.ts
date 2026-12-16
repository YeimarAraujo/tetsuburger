"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkStaff } from "@/features/auth/guard";
import { createClient } from "@/lib/supabase/server";
import { itemCategories } from "./purchases";

const allocation = z.number().nonnegative().max(9999999999.99).refine(n => Number(n.toFixed(2)) === n);
const schema = z.object({
  id: z.uuid(), version: z.iso.datetime({ offset: true }).nullable(),
  category: z.union([z.enum(itemCategories), z.literal("mixed")]).nullable(),
  food: allocation.nullable(), packaging: allocation.nullable(),
});

export async function classifyPurchase(input: unknown) {
  const staff = await checkStaff();
  if (!staff.ok) return { error: staff.error ?? "Acceso denegado." };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: "Verifica la categoría y los importes." };
  const { id, version, category, food, packaging } = parsed.data;
  const db = await createClient();
  const update = db.from("production_records").update({
    purchase_category: category,
    food_amount: category === "mixed" ? food : null,
    packaging_amount: category === "mixed" ? packaging : null,
  }).eq("id", id);
  const { data, error } = await (version ? update.eq("classified_at", version) :
    update.is("classified_at", null)).select("id").maybeSingle();
  if (error) return { error: error.code === "23514" ? "El reparto supera el total o está incompleto." : "No se pudo clasificar la compra." };
  if (!data) return { error: "La compra cambió en otra sesión. Actualiza antes de continuar." };
  revalidatePath("/admin/finanzas");
  revalidatePath("/admin/inventario");
  revalidatePath("/admin/produccion");
  return {};
}
