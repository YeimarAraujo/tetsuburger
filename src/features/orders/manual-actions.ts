"use server";

import { dedicationSchema } from "./dedication";
import { direccionConBarrio, obtenerBarrio } from "@/features/delivery/barrios";
import { z } from "zod";
import { checkStaff } from "@/features/auth/guard";
import {
  buildOrderFromItems,
  persistOrder,
} from "@/features/orders/order-builder";
import { deriveMixedAmounts } from "@/lib/payments";

export interface ManualOrderResult {
  error?: string;
  orderNumber?: number;
}

const manualSchema = z
  .object({
    customer_name: z.string().trim().min(1, "El nombre es obligatorio").max(80),
    customer_phone: z.string().trim().max(30).default(""),
    barrio: z.string().optional(),
    tarifa_barrio: z.boolean().default(false),
    customer_address: z.string().trim().max(200).default(""),
    delivery_type: z.enum(["DOMICILIO", "RECOGIDA", "LOCAL"]),
    delivery_fee: z.coerce.number().min(0).max(999_999),
    delivery_fee_retained: z.boolean().default(false),
    delivery_fee_pending: z.boolean().default(false),
    delivery_subsidy: z.number().nonnegative().max(1_000_000).multipleOf(0.01).optional(),
    courier: z.union([z.string().uuid(), z.literal("external")]).optional(),
    payment_method: z.enum(["EFECTIVO", "TRANSFERENCIA", "MIXTO"]),
    // Solo en MIXTO: lo que paga en efectivo. La transferencia la calcula el
    // servidor (total − efectivo) para que el desglose siempre sume el total.
    cash_amount: z.coerce.number().min(0).max(10_000_000).optional(),
    dedication: dedicationSchema.optional(),
    notes: z.string().trim().max(300).default(""),
    // Valor final opcional a cobrar (puede subir o bajar el total calculado).
    final_total: z.coerce.number().min(0).max(10_000_000).optional(),
  })
  .refine(
    (data) =>
      data.delivery_type !== "DOMICILIO" || data.customer_address.length >= 5,
    { message: "La dirección es obligatoria para domicilios", path: ["customer_address"] }
  );

/**
 * Pedido MANUAL (llamada, mesa, WhatsApp directo…).
 * Misma estructura de datos que un pedido WEB; nace CONFIRMADO porque
 * ya fue tomado verbalmente por el personal.
 */
export async function createManualOrder(
  payloadRaw: unknown,
  itemsRaw: unknown
): Promise<ManualOrderResult> {
  const check = await checkStaff();
  if (!check.ok) return { error: check.error };

  const parsed = manualSchema.safeParse(payloadRaw);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const built = await buildOrderFromItems(itemsRaw);
  if (built.error || !built.lines) return { error: built.error };

  const data = parsed.data;
  const subtotal = built.subtotal ?? 0;

  const isDelivery = data.delivery_type === "DOMICILIO";
  const barrio = isDelivery ? obtenerBarrio(data.barrio) : undefined;
  if (isDelivery && !barrio) return { error: "Selecciona un barrio de la lista." };
  const address = barrio ? direccionConBarrio(data.customer_address, barrio.nombre) : "";
  if (address.length > 200) return { error: "Acorta la dirección de entrega." };
  const pending = isDelivery && data.delivery_subsidy === undefined &&
    (data.delivery_fee_pending || (data.tarifa_barrio && barrio?.tarifa == null));
  const deliveryFee = isDelivery && !pending && data.delivery_subsidy === undefined
    ? (data.tarifa_barrio ? barrio?.tarifa ?? 0 : data.delivery_fee) : 0;

  const deliveryFeeRetained =
    data.delivery_fee_retained && deliveryFee > 0;
  const base = subtotal + deliveryFee;
  // Si el personal define un valor final, se guarda como ajuste con signo
  // (total = base − ajuste); si no, el pedido queda con el total calculado.
  const finalAdjustment =
    data.final_total !== undefined ? base - data.final_total : 0;
  const total = base - finalAdjustment;

  let mixed: { cash: number; transfer: number } | null = null;
  if (data.payment_method === "MIXTO") {
    const amounts = deriveMixedAmounts(total, data.cash_amount);
    if (!amounts.ok) return { error: amounts.error };
    mixed = amounts;
  }

  const persisted = await persistOrder({
    origin: "MANUAL",
    status: "CONFIRMADO",
    lines: built.lines,
    subtotal,
    deliveryFee,
    deliveryFeeRetained,
    deliveryFeePending: pending,
    deliverySubsidy: data.delivery_type === "DOMICILIO" ? data.delivery_subsidy : undefined,
    finalAdjustment,
    total,
    customerName: data.customer_name,
    customerPhone: data.customer_phone,
    customerAddress: address,
    notes: data.notes,
    dedication: data.dedication,
    deliveryType: data.delivery_type,
    courier: data.delivery_type === "DOMICILIO" ? data.courier : undefined,
    paymentMethod: data.payment_method,
    cashAmount: mixed?.cash ?? null,
    transferAmount: mixed?.transfer ?? null,
    createdBy: check.userId ?? null,
    confirmedAt: new Date().toISOString(),
  });

  if (persisted.error) return { error: persisted.error };

  return { orderNumber: persisted.orderNumber };
}
