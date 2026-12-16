"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { checkStaff } from "@/features/auth/guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { foodCategories } from "./control";
import { mealTemplate, templateRecord } from "./meal-template";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), recipe: mealTemplate }),
  z.object({ action: z.literal("update"), recipe: templateRecord }),
  z.object({
    action: z.literal("delete"),
    recipe: z.object({ id: z.uuid(), revision: z.uuid() }),
  }),
]);
export async function editTemplate(input: unknown) {
  const staff = await checkStaff();
  if (!staff.ok || !staff.userId) return { error: "Acceso restringido." };
  const result = schema.safeParse(input);
  if (!result.success)
    return {
      error:
        "Indica un nombre, las porciones y cantidades positivas con hasta tres decimales.",
    };
  const data = result.data;
  const db = createAdminClient();
  const table = db.from("staff_meal_templates");
  if (data.action === "delete") {
    const { data: removed, error } = await table
      .delete()
      .eq("id", data.recipe.id)
      .eq("revision", data.recipe.revision)
      .select("id")
      .maybeSingle();
    if (error || !removed)
      return { error: "No se pudo quitar. Actualiza la lista." };
    revalidatePath("/admin/inventario");
    return { removed: removed.id as string };
  }
  const { ingredients, title, portions } = data.recipe;
  const items = await db
    .from("inventory_items")
    .select("id,purchase_category")
    .eq("is_active", true)
    .in(
      "id",
      ingredients.map((i) => i.id),
    );
  if (
    items.error ||
    items.data?.length !== ingredients.length ||
    items.data.some((i) => !foodCategories.has(i.purchase_category))
  )
    return {
      error:
        "Revisa los ingredientes. Solo se admiten alimentos y bebidas activos.",
    };
  const values = {
    ingredients,
    title,
    portions,
    revision: crypto.randomUUID(),
    updated_at: new Date().toISOString(),
    updated_by: staff.userId,
  };
  const { data: row, error } = await (
    data.action === "update"
      ? table
          .update(values)
          .eq("id", data.recipe.id)
          .eq("revision", data.recipe.revision)
      : table.insert(values)
  )
    .select("id,title,portions,ingredients,revision")
    .maybeSingle();
  if (error || !row)
    return {
      error:
        error?.code === "23505"
          ? "Ese nombre ya existe. Elige otro o actualiza la preparación guardada."
          : "No se guardó. Actualiza la lista por si otra persona hizo cambios.",
    };
  revalidatePath("/admin/inventario");
  return { saved: templateRecord.parse(row) };
}
