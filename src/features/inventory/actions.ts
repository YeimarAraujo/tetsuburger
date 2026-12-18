"use server";

import { revalidatePath } from "next/cache";
import { itemCategories } from "@/features/finance/purchases";
import { reasons } from "./control";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export interface ActionResult {
  error?: string;
}

const inventoryItemSchema = z.object({
  daily_count: z.boolean().nullable().optional(),
  storage_zone: z.string().trim().max(50).default(""),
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
    .refine(
      (v) => v === "" || /^[0-9A-Za-z-]+$/.test(v),
      "Solo números, letras o guiones",
    )
    .default(""),
});

const movementSchema = z.object({
  inventory_item_id: z.string().uuid("Selecciona un insumo válido"),
  loss_reason: z.enum(reasons).optional(),
  movement_type: z.enum(["ENTRADA", "SALIDA", "AJUSTE"]),
  quantity: z.coerce.number().nonnegative(),
  reference: z.string().trim().max(200).default(""),
});

export async function createInventoryItem(
  input: unknown,
): Promise<ActionResult> {
  const parsed = inventoryItemSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("inventory_items").insert({
    daily_count: parsed.data.daily_count,
    storage_zone: parsed.data.storage_zone,
    purchase_category: parsed.data.purchase_category,
    name: parsed.data.name,
    unit: parsed.data.unit,
    current_stock: parsed.data.current_stock,
    min_stock: parsed.data.min_stock,
    cost: parsed.data.cost,
    barcode: parsed.data.barcode || null,
  });

  if (error) {
    if (error.code === "23505")
      return { error: "Ese código de barras ya existe" };
    return { error: "No se pudo crear el item" };
  }
  revalidatePath("/admin/inventario");
  revalidatePath("/admin/finanzas");
  return {};
}

export async function updateInventoryItem(
  id: string,
  input: unknown,
): Promise<ActionResult> {
  const parsed = inventoryItemSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("inventory_items")
    .update({
      daily_count: parsed.data.daily_count,
      storage_zone: parsed.data.storage_zone,
      purchase_category: parsed.data.purchase_category,
      name: parsed.data.name,
      min_stock: parsed.data.min_stock,
      cost: parsed.data.cost,
      barcode: parsed.data.barcode || null,
    })
    .eq("id", id);

  if (error) {
    if (error.code === "23505")
      return { error: "Ese código de barras ya existe" };
    return { error: "No se pudo actualizar" };
  }
  revalidatePath("/admin/inventario");
  revalidatePath("/admin/finanzas");
  return {};
}

// Busca un insumo por código de barras (para el lector de Compras/Inventario).
export async function findInventoryItemByBarcode(
  barcode: string,
): Promise<{ id: string; name: string; cost: number } | null> {
  const code = barcode.trim();
  if (!code) return null;

  const supabase = await createClient();
  const { data } = await supabase
    .from("inventory_items")
    .select("id, name, cost")
    .eq("is_active", true)
    .eq("barcode", code)
    .maybeSingle();

  return data ?? null;
}

export async function changeInventoryVisibility(
  ids: string[],
  active: boolean,
): Promise<ActionResult> {
  const checked = z.array(z.uuid()).min(1).max(100).safeParse(ids);
  if (!checked.success || typeof active !== "boolean")
    return { error: "Revisa los insumos seleccionados." };
  const db = await createClient();
  const { error } = await db.rpc("set_inventory_visibility", {
    ids: checked.data,
    make_active: active,
  });
  if (error)
    return {
      error:
        error.code === "P0001"
          ? error.message
          : "No se pudo actualizar la selección.",
    };
  revalidatePath("/admin", "layout");
  return {};
}

export async function registerMovement(input: unknown): Promise<ActionResult> {
  const parsed = movementSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const data = parsed.data;
  const supabase = await createClient();

  if (!data.quantity && data.movement_type !== "AJUSTE")
    return { error: "Indica una cantidad positiva." };
  const { error } = await supabase.rpc("inventory_operation", {
    p: { ...data, kind: data.movement_type },
  });
  if (error)
    return {
      error: "Movimiento rechazado. Revisa saldo, costo, categoría y cantidad.",
    };
  revalidatePath("/admin/inventario");
  revalidatePath("/admin/finanzas");
  return {};
}

const countSchema = z.object({
  day: z.iso.date(),
  phase: z.enum(["opening", "quick", "closing"]),
  lines: z.record(
    z.uuid(),
    z.object({
      quantity: z.number().min(0).max(999999999.999),
      expected: z.number(),
      version: z.string().min(1),
      pack_revision: z.uuid().optional(),
    }),
  ),
});
export async function closeCount(input: unknown): Promise<ActionResult> {
  const parsed = countSchema.safeParse(input);
  if (!parsed.success)
    return { error: "Revisa cantidades y fechas del conteo." };
  const db = await createClient();
  const { error } = await db.rpc("inventory_operation", {
    p: { ...parsed.data, kind: "count" },
  });
  if (error)
    return {
      error:
        error.code === "P0001"
          ? error.message
          : "No se pudo confirmar el conteo. Actualiza antes de reintentar.",
    };
  revalidatePath("/admin/inventario");
  revalidatePath("/admin/finanzas");
  return {};
}

const correctionSchema = z.object({
  key: z
    .string()
    .regex(/^stocktake:\d{4}-\d{2}-\d{2}:(opening|quick|closing)$/),
  item: z.uuid(),
  quantity: z.number().min(0).max(999999999.999),
  reason: z.string().trim().min(3).max(200),
  token: z
    .string()
    .regex(/^[a-f0-9]{32}$/)
    .optional(),
});
export async function correctCount(input: unknown) {
  const parsed = correctionSchema.safeParse(input);
  if (!parsed.success) return { error: "Revisa la cantidad y el motivo." };
  const { key, item, quantity, reason, token } = parsed.data;
  const db = await createClient();
  const { data, error } = await db.rpc("correct_stocktake", {
    p_key: key,
    p_item: item,
    p_quantity: quantity,
    p_reason: reason,
    p_token: token ?? null,
  });
  if (error)
    return {
      error:
        error.code === "P0001"
          ? error.message
          : "No se pudo verificar el conteo. Actualiza y vuelve a intentar.",
    };
  if (token) {
    revalidatePath("/admin/inventario");
    revalidatePath("/admin/finanzas");
    return { saved: true };
  }
  return {
    preview: data as {
      token: string;
      before: number;
      after: number;
      stock: number;
      next: number;
      stop: string | null;
      food: number | null;
      oldFood: number | null;
      affected: number;
    },
  };
}
