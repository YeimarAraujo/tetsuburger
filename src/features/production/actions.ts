"use server";

import { revalidatePath } from "next/cache";
import { conversion } from "@/features/inventory/control";
import { itemCategories } from "@/features/finance/purchases";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export interface ActionResult {
  error?: string;
}

const purchaseSchema = z.object({
  freight: z.coerce.number().min(0).max(9999999999).multipleOf(0.01).default(0),
  pack_id: z.uuid().optional(),
  revision: z.uuid().optional(),
  stock_unit: z.string().max(30).optional(),
  factor: z.coerce.number().positive().max(1000000).default(1),
  record_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida"),
  inventory_item_id: z.string().uuid().nullable().optional(),
  purchase_category: z.enum(itemCategories).nullable().optional(),
  description: z
    .string()
    .trim()
    .min(2, "La descripción es obligatoria")
    .max(200),
  quantity: z.coerce.number().positive("La cantidad debe ser mayor a 0"),
  unit: z.string().trim().max(30).default("unidad"),
  unit_cost: z.coerce.number().min(0).default(0),
  notes: z.string().trim().max(300).default(""),
  from_caja: z
    .string()
    .transform((v) => v === "true")
    .default(false),
  metodo: z.enum(["EFECTIVO", "TRANSFERENCIA"]).default("EFECTIVO"),
  /** Base de la que sale la plata (por defecto la Base de Compras). */
  bolsillo: z.enum(["COMPRAS", "GANANCIA"]).default("COMPRAS"),
});

const createItemSchema = z.object({
  purchase_category: z.enum(itemCategories).nullable().optional(),
  name: z.string().trim().min(2, "El nombre es obligatorio").max(60),
  unit: z.string().trim().max(30).default("unidad"),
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

export async function createProductionRecord(
  input: unknown,
): Promise<ActionResult> {
  const parsed = purchaseSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const data = parsed.data;
  const supabase = await createClient();
  if (data.inventory_item_id && !data.stock_unit)
    return { error: "Actualiza la selección del insumo." };
  const factor =
    data.inventory_item_id && data.stock_unit
      ? data.pack_id
        ? data.factor
        : (conversion(data.unit, data.stock_unit) ?? data.factor)
      : 1;
  if (
    (data.pack_id &&
      (!data.revision ||
        !data.inventory_item_id ||
        !Number.isInteger(data.quantity) ||
        !data.unit_cost)) ||
    factor !== data.factor ||
    Math.abs(
      data.quantity * factor - Number((data.quantity * factor).toFixed(3)),
    ) > 0.0000001
  )
    return {
      error:
        "Revisa la presentación. La entrada debe tener como máximo tres decimales.",
    };
  const { error } = await supabase.rpc("inventory_operation", {
    p: { ...data, kind: "purchase" },
  });
  if (error?.code === "P0001" && error.message.startsWith("La presentación"))
    return { error: error.message };
  if (error)
    return {
      error:
        "No se guardó la compra. Revisa unidad, cantidad, costo y saldo de caja.",
    };
  revalidatePath("/admin/gastos");
  revalidatePath("/admin/produccion");
  revalidatePath("/admin/productos");
  revalidatePath("/admin/rentabilidad");
  revalidatePath("/admin/inventario");
  revalidatePath("/admin/finanzas");
  revalidatePath("/admin/caja");
  revalidatePath("/admin");
  return {};
}

export async function createItemFromPurchase(
  input: unknown,
): Promise<ActionResult & { id?: string }> {
  const parsed = createItemSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();

  const { data: item, error } = await supabase
    .from("inventory_items")
    .insert({
      purchase_category: parsed.data.purchase_category,
      name: parsed.data.name,
      unit: parsed.data.unit,
      current_stock: 0,
      min_stock: 0,
      barcode: parsed.data.barcode || null,
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505")
      return { error: "Ese código de barras ya existe" };
    return { error: "No se pudo crear el insumo" };
  }

  revalidatePath("/admin/produccion");
  revalidatePath("/admin/inventario");
  revalidatePath("/admin/finanzas");
  return { id: item.id };
}
