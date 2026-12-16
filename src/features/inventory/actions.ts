"use server";

import { revalidatePath } from "next/cache";
import { itemCategories } from "@/features/finance/purchases";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export interface ActionResult {
  error?: string;
}

const inventoryItemSchema = z.object({
  purchase_category: z.enum(itemCategories).nullable().optional(),
  name: z.string().trim().min(2, "El nombre es obligatorio").max(60),
  unit: z.string().trim().max(30).default("unidad"),
  current_stock: z.coerce.number().min(0).default(0),
  min_stock: z.coerce.number().min(0).default(0),
  cost: z.coerce.number().min(0).default(0),
  barcode: z
    .string()
    .trim()
    .max(30, "El código es muy largo")
    .refine((v) => v === "" || /^[0-9A-Za-z-]+$/.test(v), "Solo números, letras o guiones")
    .default(""),
});

const movementSchema = z.object({
  inventory_item_id: z.string().uuid("Selecciona un insumo válido"),
  movement_type: z.enum(["ENTRADA", "SALIDA", "AJUSTE"]),
  quantity: z.coerce.number().refine((n) => n !== 0, "La cantidad no puede ser 0"),
  reference: z.string().trim().max(200).default(""),
});

export async function createInventoryItem(input: unknown): Promise<ActionResult> {
  const parsed = inventoryItemSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("inventory_items").insert({
    purchase_category: parsed.data.purchase_category,
    name: parsed.data.name,
    unit: parsed.data.unit,
    current_stock: parsed.data.current_stock,
    min_stock: parsed.data.min_stock,
    cost: parsed.data.cost,
    barcode: parsed.data.barcode || null,
  });

  if (error) {
    if (error.code === "23505") return { error: "Ese código de barras ya existe" };
    return { error: "No se pudo crear el item" };
  }
  revalidatePath("/admin/inventario");
  revalidatePath("/admin/finanzas");
  return {};
}

export async function updateInventoryItem(id: string, input: unknown): Promise<ActionResult> {
  const parsed = inventoryItemSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("inventory_items")
    .update({
      purchase_category: parsed.data.purchase_category,
      name: parsed.data.name,
      unit: parsed.data.unit,
      current_stock: parsed.data.current_stock,
      min_stock: parsed.data.min_stock,
      cost: parsed.data.cost,
      barcode: parsed.data.barcode || null,
    })
    .eq("id", id);

  if (error) {
    if (error.code === "23505") return { error: "Ese código de barras ya existe" };
    return { error: "No se pudo actualizar" };
  }
  revalidatePath("/admin/inventario");
  revalidatePath("/admin/finanzas");
  return {};
}

// Busca un insumo por código de barras (para el lector de Compras/Inventario).
export async function findInventoryItemByBarcode(
  barcode: string
): Promise<{ id: string; name: string; cost: number } | null> {
  const code = barcode.trim();
  if (!code) return null;

  const supabase = await createClient();
  const { data } = await supabase
    .from("inventory_items")
    .select("id, name, cost")
    .eq("barcode", code)
    .maybeSingle();

  return data ?? null;
}

export async function registerMovement(input: unknown): Promise<ActionResult> {
  const parsed = movementSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const data = parsed.data;
  const supabase = await createClient();

  const { error } = await supabase.from("inventory_movements").insert({
    inventory_item_id: data.inventory_item_id,
    movement_type: data.movement_type,
    quantity: Math.abs(data.quantity),
    reference: data.reference,
  });

  if (error) return { error: "No se pudo registrar el movimiento" };

  const { data: item } = await supabase
    .from("inventory_items")
    .select("current_stock")
    .eq("id", data.inventory_item_id)
    .single();

  if (item) {
    let newStock = Number(item.current_stock);
    switch (data.movement_type) {
      case "ENTRADA":
        newStock += Math.abs(data.quantity);
        break;
      case "SALIDA":
        newStock -= Math.abs(data.quantity);
        break;
      case "AJUSTE":
        newStock = Math.abs(data.quantity);
        break;
    }

    await supabase
      .from("inventory_items")
      .update({ current_stock: Math.max(0, newStock) })
      .eq("id", data.inventory_item_id);
  }

  revalidatePath("/admin/inventario");
  revalidatePath("/admin/finanzas");
  return {};
}
