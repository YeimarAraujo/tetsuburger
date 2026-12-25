import { addonLabel } from "../../lib/addons";
import { formatCOP, formatOrderNumber } from "../../lib/format";
import { lineUnitValue } from "../../lib/order-edit";
import { paymentLabel } from "../../lib/payments";
import type { BoardOrder } from "../../components/admin/orders/orders-board";

export type TicketLine = {
  text: string;
  size: number;
  right?: string; // precio alineado a la derecha
  invert?: boolean; // texto blanco sobre franja negra
  center?: boolean;
};

function cashToCollect(order: BoardOrder) {
  if (order.payment_method === "TRANSFERENCIA") return 0;
  if (order.payment_method === "MIXTO") return Number(order.cash_amount ?? 0);
  return Number(order.total);
}

export type TicketMode = "Cocina" | "Despacho" | "Comanda" | "Cliente";

// El agente Windows usa Comanda por defecto; la copia Cliente solo se renderiza en el navegador.
export function kitchenTicketLines(
  order: BoardOrder,
  changes: string[],
  courier?: string,
  mode: TicketMode = "Comanda",
  hasMenuQR = false,
): TicketLine[] {
  const lines: TicketLine[] = [];
  const client = mode === "Cliente";
  function add(text: string, size = 22, opts: Omit<TicketLine, "text" | "size"> = {}) {
    lines.push({ text, size, ...opts });
  }
  const divider = () => add("________________________", 20);

  const isDelivery = order.delivery_type === "DOMICILIO";
  const isPickup = order.delivery_type === "RECOGIDA";
  const num = order.origin === "PRUEBA" ? order.id : formatOrderNumber(order.order_number);

  /* ── Encabezado ── */
  if (order.origin === "PRUEBA") add("PRUEBA · NO PREPARAR", 28);
  add("TETSU BURGER", 28, { center: true });
  add((client ? "PEDIDO " : "COMANDA ") + num, 28, { center: true });
  if (isPickup) add("RECOGER EN EL LOCAL", 18, { center: true, invert: true });
  if (order.status === "PENDIENTE") add("PENDIENTE DE CONFIRMACIÓN", 22, { center: true });
  add(
    (isPickup ? "" : isDelivery ? "Domicilio · " : "Local · ") +
    new Date(order.created_at).toLocaleString("es-CO", {
      timeZone: "America/Bogota",
      dateStyle: "short",
      timeStyle: "short",
    }),
    19,
    { center: true },
  );

  add(" ", 8);
  const transfer = order.payment_method === "TRANSFERENCIA";
  const mixed = order.payment_method === "MIXTO";
  add(paymentLabel(order.payment_method).toUpperCase(), client ? 30 : transfer ? 36 : 44,
    { invert: true, center: true });
  const cash = cashToCollect(order);
  const bank = Number(order.transfer_amount);
  const invalidSplit = mixed && (order.cash_amount == null || order.transfer_amount == null ||
    cash < 0 || bank < 0 || !(Math.abs(cash + bank - Number(order.total)) <= 0.01));
  if (invalidSplit) {
    add("Distribución del pago por confirmar", 18);
  } else if (mixed) {
    add("Efectivo", 24, { right: formatCOP(Number(order.cash_amount ?? 0)) });
    add("Transferencia", 24, {
      right: formatCOP(Number(order.transfer_amount ?? 0)),
    });
  }
  if ((mixed || order.payment_method === "EFECTIVO") && order.status !== "ENTREGADO") {
    if (isDelivery && order.delivery_fee_pending)
      add("Cobro por confirmar", 21, { center: true });
    else if (!invalidSplit && Number.isFinite(cash) && cash > 0)
      add("COBRAR " + formatCOP(cash), 28, { center: true });
  }

  /* ── Cliente / entrega ── */
  function recipient() {
    divider();
    add(order.customer_name, 24);
    const phone = order.customer_phone?.replace(/\D/g, "");
    if (!client) add(order.customer_phone || "Sin teléfono", 21);
    else if (phone) add("Tel: " + phone, 21);
    if (isDelivery) {
      const [address, neighborhood] = (order.customer_address ?? "").split(/,\s*barrio\s*:\s*/i);
      add(address.trim() || "Dirección por confirmar", 22);
      if (neighborhood?.trim()) add("Barrio: " + neighborhood.trim(), 21);
      if (!client || courier) add("Domiciliario: " + (courier || "Por asignar"), 18);
    }
  }
  if (mode !== "Cocina") recipient();
  divider();

  /* ── Productos con precio ── */
  if (client) add("Detalle del pedido", 20, { right: "COP" });
  for (const item of order.items ?? []) {
    const lineTotal = item.is_gift ? 0 : lineUnitValue(item) * item.quantity;
    add(
      item.quantity + " x " + item.product_name + (item.is_gift ? " (regalo)" : ""),
      20,
      { right: item.is_gift ? "Regalo" : formatCOP(lineTotal) },
    );
    if (client && !item.is_gift && item.quantity > 1)
      add("Valor unitario " + formatCOP(lineUnitValue(item)), 17);
    for (const a of item.order_item_addons ?? [])
      add(
        "+ " +
        addonLabel({
          id: a.addon_id ?? a.addon_name,
          name: a.addon_name,
          price: a.addon_price,
          quantity: a.quantity,
          target: a.target as "EACH" | "HAMBURGUESA" | "PERRO" | undefined,
        }),
        20,
      );
  }

  if (mode === "Cocina") recipient();
  /* ── Ajustes de insumos (sin tomate, etc.) ── */
  if (changes.length) {
    divider();
    add("AJUSTES DEL PEDIDO");
    changes.forEach((x) => add(x));
  }
  if (order.notes) {
    divider();
    add("NOTA: " + order.notes);
  }

  /* ── Totales ── */
  divider();
  add("Subtotal", 22, { right: formatCOP(Number(order.subtotal)) });
  if (isDelivery)
    add("Domicilio", 22, {
      right:
        Number(order.delivery_fee) > 0
          ? formatCOP(Number(order.delivery_fee))
          : order.delivery_fee_pending
            ? "Por definir"
            : "Gratis",
    });
  const adj = Number(order.final_adjustment ?? 0);
  if (adj !== 0)
    add(adj > 0 ? "Descuento" : "Recargo", 22, { right: (adj > 0 ? "- " : "+ ") + formatCOP(Math.abs(adj)) });
  add(isDelivery && order.delivery_fee_pending ? "PROVISIONAL" : "TOTAL", 27, { right: formatCOP(Number(order.total)) });

  add(" ", 12);
  if (client) {
    add("¡Gracias por elegir Tetsu Burger!", 19, { center: true });
    divider();
    add("Resumen informativo del pedido. No acredita el pago ni sustituye la factura de venta o el documento equivalente.", 15, { center: true });
    add("Estatuto Tributario, arts. 615 y 616-1.", 14, { center: true });
    add("Decreto 1625 de 2016, art. 1.6.1.4.11.", 14, { center: true });
    divider();
    add("¿Otro pedido?", 23, { center: true });
    add(hasMenuQR ? "Escanea para ver el menú" : "Visita nuestro menú", 19, { center: true });
    add("tetsuburger.vercel.app", 17, { center: true });
  } else add("Comanda interna · No es factura", 18, { center: true });

  return lines;
}

/** El ticket único del cliente no expone cantidades internas de insumos. */
export function customerTicketLines(order: BoardOrder, changes: string[], courier?: string, hasMenuQR = true) {
  return kitchenTicketLines(order, changes.filter(x => x.startsWith("Sin ")), courier, "Cliente", hasMenuQR);
}
