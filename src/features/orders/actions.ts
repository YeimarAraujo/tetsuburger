"use server";

import { cookies, headers } from "next/headers";
import { direccionConBarrio, obtenerBarrio } from "@/features/delivery/barrios";
import { resolverDomicilio } from "@/features/delivery/comunas";
import { z } from "zod";
import { site } from "@/config/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeOpenStatus } from "@/lib/business-hours";
import { formatCOP } from "@/lib/format";
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { verifyTurnstile } from "@/lib/turnstile";
import { addonLabel } from "@/lib/addons";
import { buildWhatsappMessage } from "@/lib/whatsapp";
import { ADDRESS_MIN, CHECKOUT_MESSAGES, NAME_MIN, PHONE_RE } from "@/lib/checkout-validation";
import {
  buildOrderFromItems,
  persistOrder,
} from "@/features/orders/order-builder";
import { resolveOrderPromotions } from "@/features/promotions/server";
import { isDynamicPricingEnabled, loadCheckoutQuote, QUOTE_COOKIE, quoteCredentials, quoteSessionSchema } from "@/features/delivery/quote-service";

export interface PlaceOrderResult {
  error?: string;
  orderNumber?: number;
  total?: number;
  whatsappUrl?: string;
  confirmationToken?: string;
}

// import { dedicationSchema } from "./dedication";
const customerSchema = z.object({
  delivery_pin:z.object({latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)}).optional(),
  checkout_attempt: z.string().uuid().optional(),
  delivery_quote: z.string().uuid().optional(),
  customer_name: z.string().trim().min(NAME_MIN, CHECKOUT_MESSAGES.name).max(80),
  customer_phone: z
    .string()
    .trim()
    .regex(PHONE_RE, CHECKOUT_MESSAGES.phone),
  barrio: z.string().optional(),
  customer_address: z.string().trim().max(200).default(""),
  delivery_type: z.enum(["DOMICILIO", "RECOGIDA"]).default("DOMICILIO"),
  // dedication: dedicationSchema.optional(),
  notes: z.string().trim().max(300).default(""),
  payment_method: z.enum(["EFECTIVO", "TRANSFERENCIA"]),
  accepted_terms: z.boolean().refine((value) => value === true, {
    message: "Debes aceptar los términos y la política de privacidad",
  }),
  turnstile_token: z.string().trim().max(4000).default(""),
  // Honeypot: debe llegar vacío; si trae algo es un bot.
  website: z.string().max(500).default(""),
})
  .refine(
    (data) => data.delivery_type !== "DOMICILIO" || data.customer_address.length >= ADDRESS_MIN,
    { message: CHECKOUT_MESSAGES.address, path: ["customer_address"] }
  );

export async function placeOrder(
  customerRaw: unknown,
  itemsRaw: unknown
): Promise<PlaceOrderResult> {
  const parsedCustomer = customerSchema.safeParse(customerRaw);
  if (!parsedCustomer.success) {
    return { error: parsedCustomer.error.issues[0].message };
  }

  // Honeypot: responde como enviado para no dar pistas al bot, sin registrar.
  if (parsedCustomer.data.website) {
    return { error: "No se pudo registrar el pedido. Intenta de nuevo." };
  }

  // Rate limit: 10 pedidos / 10 min por IP
  const hdrs = await headers();
  const ip =
    hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    hdrs.get("x-real-ip") ??
    "anonymous";
  const { allowed } = await rateLimit(`placeOrder:${ip}`, RATE_LIMITS.placeOrder);
  if (!allowed) {
    return { error: "Has hecho muchos pedidos recientemente. Intenta en unos minutos." };
  }

  const attempt = parsedCustomer.data.checkout_attempt;
  if (attempt) {
    const { data: previous, error } = await createAdminClient().from("orders")
      .select("order_number,confirmation_token,total").eq("checkout_attempt", attempt).maybeSingle();
    if (error) return { error: "No se pudo verificar el pedido. Intenta de nuevo." };
    if (previous) return {
      orderNumber: previous.order_number, confirmationToken: previous.confirmation_token, total: previous.total,
    };
  }

  const turnstile = await verifyTurnstile(
    parsedCustomer.data.turnstile_token,
    ip
  );
  if (!turnstile.ok) {
    return {
      error:
        turnstile.error ?? "No se pudo verificar la seguridad. Intenta de nuevo.",
    };
  }

  const built = await buildOrderFromItems(itemsRaw);
  if (built.error || !built.lines) return { error: built.error };

  const supabase = createAdminClient();

  const [{ data: settingsRows, error: settingsError }, { data: hours, error: hoursError }] = await Promise.all([
    supabase.from("settings").select("key, value"),
    supabase.from("business_hours").select("*"),
  ]);

  if (settingsError || hoursError) return { error: "No se pudo verificar el horario o el valor del domicilio. Intenta de nuevo." };
  const settings = Object.fromEntries(
    (settingsRows ?? []).map((r) => [r.key, r.value])
  ) as Record<string, unknown>;

  if (settings.store_temporarily_closed === true) {
    return { error: String(settings.closed_message ?? "Estamos cerrados temporalmente.") };
  }

  const allowOutside = settings.allow_orders_outside_hours === true;
  if (!allowOutside && hours) {
    const status = computeOpenStatus(hours, false, undefined);
    if (!status.isOpen) {
      return { error: `${status.message}. El pedido no puede registrarse fuera del horario.` };
    }
  }

  const minOrderTotal = Number(settings.min_order_total ?? 0);
  const subtotal = built.subtotal ?? 0;

  if (minOrderTotal > 0 && subtotal < minOrderTotal) {
    return { error: `El pedido mínimo es de ${formatCOP(minOrderTotal)}.` };
  }

  const customer = parsedCustomer.data;
  const isDelivery = customer.delivery_type === "DOMICILIO";

  // Promociones por monto (domicilio gratis / regalo sorpresa): se deciden aquí,
  // en el servidor, con el subtotal ya recalculado.
  const promo = await resolveOrderPromotions({
    subtotal,
    deliveryType: customer.delivery_type,
    lines: built.lines,
  });

  const barrio = isDelivery ? obtenerBarrio(customer.barrio) : undefined;
  if (isDelivery && !barrio) return { error: "Selecciona un barrio de la lista." };
  const address = barrio ? direccionConBarrio(customer.customer_address, barrio.nombre) : customer.customer_address;
  if (address.length > 200) return { error: "Acorta la dirección de entrega." };

  let orderQuote: { id: string; sessionHash: string; addressHash: string } | undefined;
  let quote: { fee: number | null } | null = null;
  if (isDelivery && isDynamicPricingEnabled(settings)) {
    const session = quoteSessionSchema.safeParse((await cookies()).get(QUOTE_COOKIE)?.value);
    if (!attempt || !customer.delivery_quote || !session.success) {
      return { error: "Cotiza el domicilio antes de confirmar." };
    }
    orderQuote = { id: customer.delivery_quote, ...quoteCredentials(session.data, address) };
    try {
      quote = await loadCheckoutQuote(orderQuote.id, orderQuote);
    } catch {
      return { error: "No se pudo verificar la cotización del domicilio. Intenta de nuevo." };
    }
    if (!quote) return { error: "Cotiza el domicilio de nuevo antes de confirmar." };
  }
  const rate = quote ? quote.fee : barrio?.tarifa ?? null;
  const { fee: deliveryFee, pending: deliveryFeePending } =
    resolverDomicilio(isDelivery, promo.freeDelivery, rate);
  const total = subtotal + deliveryFee;

  const persisted = await persistOrder({
    checkoutAttempt: attempt,
    deliveryQuote: orderQuote,
    origin: "WEB",
    status: "PENDIENTE",
    lines: built.lines,
    subtotal,
    deliveryFee,
    deliveryFeeRetained: false,
    deliveryFeePending,
    total,
    customerName: customer.customer_name,
    customerPhone: customer.customer_phone,
    // En recolecta la dirección se guarda como referencia (no se descarta).
    customerAddress: address,
    // dedication: customer.dedication,
    notes: customer.notes,
    deliveryType: isDelivery ? "DOMICILIO" : "RECOGIDA",
    paymentMethod: customer.payment_method,
    createdBy: null,
    confirmedAt: null,
    acceptedTermsAt: new Date().toISOString(),
    policyVersion: site.legal.policyVersion,
    freeDelivery: promo.freeDelivery,
    gift: promo.gift,
  });

  if (persisted.error || !persisted.orderNumber) {
    return { error: persisted.error ?? "No se pudo registrar el pedido" };
  }

  if(isDelivery&&customer.delivery_pin&&persisted.orderId){
    try {
      const {error}=await supabase.from("delivery_pins").insert({order_id:persisted.orderId,...customer.delivery_pin});
      if(error&&error.code!=="23505")console.error("No se guardó el punto de entrega",error.code);
    }catch{console.error("Punto de entrega no disponible")}
  }
  const waNumber = String(settings.whatsapp_number ?? "").replace(/[^0-9]/g, "");
  if (!waNumber) {
    return {
      orderNumber: persisted.orderNumber,
      total,
      confirmationToken: persisted.confirmationToken,
      error: "Pedido registrado, pero falta configurar el número de WhatsApp.",
    };
  }

  const lines = built.lines.map((line) => {
    const base = `${line.quantity}x ${line.productName}`;
    if (line.addons.length === 0) return `${base} (${formatCOP(line.unitPrice * line.quantity)})`;
    const extras = line.addons.map((a) => addonLabel(a)).join(", ");
    return `${base} (${formatCOP(line.unitPrice * line.quantity)}) · + ${extras}`;
  });

  const message = buildWhatsappMessage({
    deliveryFeePending,
    orderNumber: persisted.orderNumber,
    lines,
    subtotal,
    deliveryFee,
    total,
    paymentMethod: customer.payment_method,
    name: customer.customer_name,
    phone: customer.customer_phone,
    address: isDelivery ? address : "",
    notes: customer.notes,
    deliveryType: isDelivery ? "DOMICILIO" : "RECOGIDA",
    freeDelivery: promo.freeDelivery,
    gifts: (persisted.giftsSaved ?? []).map((name) => `1x ${name}`),
  });

  const whatsappUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`;

  return {
    orderNumber: persisted.orderNumber,
    total,
    whatsappUrl,
    confirmationToken: persisted.confirmationToken,
  };
}
