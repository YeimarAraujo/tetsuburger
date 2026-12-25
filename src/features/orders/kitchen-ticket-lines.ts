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

// Fuente única del contenido para vista previa web y agente Windows.
export function kitchenTicketLines(order: BoardOrder, changes: string[], courier?: string): TicketLine[] {
  const lines: TicketLine[] = [];
  function add(text: string, size=22, opts: Omit<TicketLine, "text" | "size">={}) {
    lines.push({text, size, ...opts});
  }
  const divider = () => add("________________________", 20);
  const isDelivery = order.delivery_type === "DOMICILIO";
  const isPickup = order.delivery_type === "RECOGIDA";
  const num = order.origin === "PRUEBA" ? order.id : formatOrderNumber(order.order_number);

  /* ── Encabezado ── */
  if (order.origin === "PRUEBA") add("PRUEBA · NO PREPARAR", 28);
  add("TETSU BURGER", 28, { center: true });
  add("COMANDA " + num, 28, { center: true });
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
  // Transferencia: pequeña y normal. Efectivo y mixto: grande en franja negra.
  if (order.payment_method === "TRANSFERENCIA")
    add("Pago: " + paymentLabel(order.payment_method), 20, { center: true });
  else
    add(paymentLabel(order.payment_method).toUpperCase(), 44, {
      invert: true,
      center: true,
    });
  if (order.payment_method === "MIXTO") {
    add("Efectivo", 24, { right: formatCOP(Number(order.cash_amount ?? 0)) });
    add("Transferencia", 24, {
      right: formatCOP(Number(order.transfer_amount ?? 0)),
    });
  }
  const cash = cashToCollect(order);
  // Transferencia: sin línea de cobro, solo se muestra el medio de pago.
  if (cash > 0)
    add("COBRAR EFECTIVO: " + formatCOP(cash), 28, { center: true });

  /* ── Cliente / entrega ── */
  divider();
  add(order.customer_name, 18);
  add(order.customer_phone || "Sin teléfono", 18);
  if (isDelivery) {
    add(order.customer_address || "Falta dirección", 18);
    add("Domiciliario: " + (courier || "Por asignar"), 18);
  }
  divider();

  /* ── Productos con precio ── */
  for (const item of order.items ?? []) {
    const lineTotal = item.is_gift ? 0 : lineUnitValue(item) * item.quantity;
    add(
      item.quantity + " x " + item.product_name + (item.is_gift ? " (regalo)" : ""),
      20,
      { right: item.is_gift ? "Regalo" : formatCOP(lineTotal) },
    );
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
    add("Ajuste", 22, { right: (adj > 0 ? "- " : "+ ") + formatCOP(Math.abs(adj)) });
  add("TOTAL", 30, { right: formatCOP(Number(order.total)) });

  add(" ", 12);
  add("Comanda interna · No es factura", 18, { center: true });

  return lines;
}
