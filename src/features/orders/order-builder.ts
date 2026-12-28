import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import type { CartAddon } from "@/store/cart";
import type { PaymentMethod } from "@/types/db";

/**
 * Lógica compartida por pedidos WEB y MANUALES:
 * valida los items contra la base de datos y recalcula todo server-side.
 */

export const orderAddonsSchema = z
  .array(
    z.object({
      addon_id: z.string().uuid(),
      quantity: z.number().int().min(1).max(10).default(1),
      target: z.enum(["EACH", "HAMBURGUESA", "PERRO"]).optional(),
      components: z.number().int().min(1).optional(),
    })
  )
  .max(15)
  .default([]);

export const orderItemsSchema = z
  .array(
    z.object({
      product_id: z.string().uuid(),
      quantity: z.number().int().min(1).max(50),
      addons: orderAddonsSchema,
    })
  )
  .min(1, "El carrito está vacío")
  .max(40);

export interface PreparedLine {
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  addons: CartAddon[];
}

export interface BuildResult {
  error?: string;
  lines?: PreparedLine[];
  subtotal?: number;
}

export async function buildOrderFromItems(itemsRaw: unknown): Promise<BuildResult> {
  const parsed = orderItemsSchema.safeParse(itemsRaw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = createAdminClient();

  const productIds = [...new Set(parsed.data.map((i) => i.product_id))];
  const allAddonIds = [
    ...new Set(parsed.data.flatMap((i) => i.addons.map((a) => a.addon_id))),
  ];

  const [{ data: products }, { data: addons }] = await Promise.all([
    supabase
      .from("products")
      .select(
        "id, name, price, is_active, is_available, conteo_hamburguesas, conteo_perros"
      )
      .in("id", productIds),
    allAddonIds.length > 0
      ? supabase
          .from("addons")
          .select("id, name, price, is_active")
          .in("id", allAddonIds)
      : Promise.resolve({
          data: [] as { id: string; name: string; price: number; is_active: boolean }[] | null,
        }),
  ]);

  const productMap = new Map((products ?? []).map((p) => [p.id, p]));
  const addonMap = new Map((addons ?? []).map((a) => [a.id, a]));

  let subtotal = 0;
  const lines: PreparedLine[] = [];

  for (const item of parsed.data) {
    const product = productMap.get(item.product_id);

    if (!product || !product.is_active || !product.is_available) {
      return { error: "Un producto de tu pedido ya no está disponible." };
    }

    const itemAddons: CartAddon[] = [];
    for (const entry of item.addons) {
      const addon = addonMap.get(entry.addon_id);
      if (!addon || !addon.is_active) {
        return { error: "Un adicional ya no está disponible." };
      }

      const hamburguesas = Number(product.conteo_hamburguesas) || 0;
      const perros = Number(product.conteo_perros) || 0;
      const comboCount = hamburguesas + perros;
      const isCombo = comboCount >= 2;

      if (entry.target) {
        if (!isCombo) {
          return {
            error: `"${addon.name}" tiene destinatario específico, pero ${product.name} no es un combo.`,
          };
        }
        if (entry.target === "HAMBURGUESA" && hamburguesas <= 0) {
          return {
            error: `El combo ${product.name} no incluye hamburguesas para añadirle "${addon.name}".`,
          };
        }
        if (entry.target === "PERRO" && perros <= 0) {
          return {
            error: `El combo ${product.name} no incluye perros para añadirle "${addon.name}".`,
          };
        }
      }

      itemAddons.push({
        id: addon.id,
        name: addon.name,
        price: Number(addon.price),
        quantity: entry.quantity,
        target: entry.target,
        components:
          entry.target === "EACH"
            ? Math.max(1, comboCount)
            : undefined,
      });
    }

    subtotal += Number(product.price) * item.quantity;
    subtotal +=
      itemAddons.reduce(
        (s, a) =>
          s + a.price * (a.quantity ?? 1) * (a.target === "EACH" ? (a.components ?? 1) : 1),
        0
      ) * item.quantity;

    lines.push({
      productId: product.id,
      productName: product.name,
      unitPrice: Number(product.price),
      quantity: item.quantity,
      addons: itemAddons,
    });
  }

  return { lines, subtotal };
}

const ORDER_SAVE_ERROR = "No se pudo registrar el pedido. Intenta de nuevo.";

/** Inserta el pedido + líneas + adicionales con snapshots históricos */
export async function persistOrder(params: {
  dedication?: import("./dedication").Dedication;
  checkoutAttempt?: string;
  deliveryQuote?: { id: string; sessionHash: string; addressHash: string };
  origin: "WEB" | "MANUAL";
  status: "PENDIENTE" | "CONFIRMADO";
  lines: PreparedLine[];
  subtotal: number;
  deliveryFee: number;
  deliveryFeeRetained: boolean;
  deliveryFeePending?: boolean;
  deliverySubsidy?: number;
  finalAdjustment?: number;
  total: number;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  notes: string;
  deliveryType: "DOMICILIO" | "RECOGIDA" | "LOCAL";
  courier?: string;
  paymentMethod: PaymentMethod;
  /** Solo para MIXTO: desglose que suma el total (lo deriva el servidor). */
  cashAmount?: number | null;
  transferAmount?: number | null;
  createdBy: string | null;
  confirmedAt: string | null;
  acceptedTermsAt?: string | null;
  policyVersion?: string | null;
  /** Domicilio gratis por promoción (solo pedidos web). */
  freeDelivery?: boolean;
  /** Regalo por promoción: se guarda como línea a $0 marcada is_gift. */
  gift?: { productId: string; productName: string } | null;
}): Promise<{
  error?: string;
  orderId?: string;
  orderNumber?: number;
  confirmationToken?: string;
  /** Regalos que realmente quedaron guardados en el pedido. */
  giftsSaved?: string[];
}> {
  const supabase = createAdminClient();

  const args = {
    p_header: {
      origin: params.origin,
      status: params.status,
      customer_name: params.customerName,
      customer_phone: params.customerPhone,
      customer_address: params.customerAddress,
      delivery_type: params.deliveryType,
      ...(params.courier ? {
        courier_id: params.courier === "external" ? null : params.courier,
        courier_external: params.courier === "external",
      } : {}),
      payment_method: params.paymentMethod,
      // Solo se envían en MIXTO: así los pedidos normales no dependen de las
      // columnas nuevas (migración 0036).
      ...(params.paymentMethod === "MIXTO"
        ? { cash_amount: params.cashAmount ?? null, transfer_amount: params.transferAmount ?? null }
        : {}),
      delivery_fee: params.deliveryFee,
      ...(params.deliveryFeePending ? { delivery_fee_pending: true } : {}),
      ...(params.deliverySubsidy !== undefined ? { delivery_subsidy: params.deliverySubsidy } : {}),
      // Solo se envía cuando aplica, así los pedidos normales no dependen de la
      // columna nueva (migración 0037).
      ...(params.freeDelivery ? { free_delivery: true } : {}),
      delivery_fee_retained: params.deliveryFeeRetained,
      subtotal: params.subtotal,
      final_adjustment: params.finalAdjustment ?? 0,
      total: params.total,
      notes: params.notes,
      created_by: params.createdBy,
      ...(params.confirmedAt ? { confirmed_at: params.confirmedAt } : {}),
      ...(params.acceptedTermsAt
        ? {
            accepted_terms_at: params.acceptedTermsAt,
            policy_version: params.policyVersion ?? null,
          }
        : {}),
    },
    p_lines: params.lines,
    p_gift: params.gift ?? null,
    p_attempt: params.checkoutAttempt ?? null,
  };
  const quote = params.deliveryQuote;
  // Tienda desactivada. Habilitar junto con checkout-form, actions y el bloque SQL de 0071.
  // if (params.origin === "WEB" && params.dedication) {
  //   const {data,error}=await supabase.rpc("save_web_dedication", {
  //     ...args, p_content:params.dedication, p_quote:quote?.id ?? null,
  //     p_session_hash:quote?.sessionHash ?? null, p_address_hash:quote?.addressHash ?? null,
  //   });
  //   return error || !data ? {error: ORDER_SAVE_ERROR} : data;
  // }
  const { data, error } = quote
    ? await supabase.rpc("save_quoted_order", {
        ...args, p_quote: quote.id, p_session_hash: quote.sessionHash, p_address_hash: quote.addressHash,
      })
    : params.dedication && params.origin === "MANUAL"
      ? await supabase.rpc("save_dedicated_order", { ...args, p_content: params.dedication })
      : await supabase.rpc("save_order", args);
  if (error || !data) {
    console.error("save_order failed", error?.code);
    return { error: error?.code === "P0001" ? error.message : ORDER_SAVE_ERROR };
  }
  return data;
}
