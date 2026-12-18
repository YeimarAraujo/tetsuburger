import type { BoardOrder } from "@/components/admin/orders/orders-board";
import type { CartAddon } from "@/store/cart";

export type Recipe = { source: string; item: string; quantity: number };
export type Supply = {
  id: string;
  name: string;
  unit: string;
  cost: number;
  current_stock: number;
};
export type Catalog = { recipes: Recipe[]; supplies: Supply[] };
export type PracticeDraft = {
  lines: {
    product: { id: string; name: string; price: number };
    quantity: number;
    addons: CartAddon[];
  }[];
  customerName: string;
  customerPhone: string;
  address: string;
  barrio: string;
  courier: string;
  deliveryType: string;
  paymentMethod: string;
  cash: number | null;
  notes: string;
  fee: number;
  total: number;
  subtotal: number;
  pending: boolean;
  subsidy: number;
};
export type PracticeOrder = {
  order: BoardOrder;
  courier: string;
  needs: Record<string, number>;
  missing: string[];
  edits: Record<string, number>;
};
export const practiceNumber = (n: number) =>
  "PRUEBA-" + String(n).padStart(3, "0");
export function practiceOrder(
  d: PracticeDraft,
  number: number,
  recipes: Recipe[],
  created: string,
): PracticeOrder {
  const needs: Record<string, number> = {};
  const missing = new Set<string>();
  function add(source: string, name: string, units: number) {
    const rows = recipes.filter((r) => r.source === source);
    if (!rows.length) missing.add(name);
    for (const r of rows)
      needs[r.item] =
        Math.round(((needs[r.item] ?? 0) + r.quantity * units) * 1000) / 1000;
  }
  const id = practiceNumber(number);
  const items = d.lines.map((line, i) => {
    const row = id + "-" + i;
    add("product:" + line.product.id, line.product.name, line.quantity);
    return {
      id: row,
      product_name: line.product.name,
      quantity: line.quantity,
      unit_price: line.product.price,
      order_item_addons: line.addons.map((a, n) => {
        add(
          "addon:" + a.id,
          a.name,
          line.quantity *
            (a.quantity ?? 1) *
            (a.target === "EACH" ? (a.components ?? 1) : 1),
        );
        return {
          id: row + "-" + n,
          order_item_id: row,
          addon_id: a.id,
          addon_name: a.name,
          addon_price: a.price,
          quantity: a.quantity ?? 1,
          target: a.target ?? null,
          components_qty: a.components ?? null,
        };
      }),
    };
  });
  const delivery = d.deliveryType === "DOMICILIO";
  return {
    order: {
      id,
      origin: "PRUEBA",
      order_number: number,
      status: "PENDIENTE",
      customer_name: d.customerName.trim() || "Cliente de prueba",
      customer_phone: d.customerPhone,
      customer_address: delivery ? d.address + ", Barrio: " + d.barrio : "",
      delivery_type: d.deliveryType,
      payment_method: d.paymentMethod,
      cash_amount: d.cash,
      transfer_amount: d.cash === null ? null : d.total - d.cash,
      delivery_fee: d.fee,
      delivery_fee_pending: delivery && d.pending,
      delivery_subsidy: delivery ? d.subsidy : 0,
      delivery_fee_retained: false,
      subtotal: d.subtotal,
      final_adjustment: d.total - d.subtotal - d.fee,
      total: d.total,
      notes: d.notes,
      created_at: created,
      items,
    },
    courier: delivery ? d.courier : "",
    needs,
    edits: {},
    missing: [...missing],
  };
}
export function advance(p: PracticeOrder): PracticeOrder {
  const delivery = p.order.delivery_type === "DOMICILIO";
  const stages = [
    "PENDIENTE",
    "CONFIRMADO",
    "EN_PREPARACION",
    "LISTO",
    ...(delivery ? ["EN_CAMINO"] : []),
    "ENTREGADO",
  ] as const;
  const index = stages.indexOf(p.order.status);
  if (
    index < 0 ||
    !stages[index + 1] ||
    (delivery && p.order.status === "LISTO" && !p.courier)
  )
    return p;
  return {
    ...p,
    order: { ...p.order, status: stages[index + 1] as BoardOrder["status"] },
  };
}
export function impact(p: PracticeOrder, supplies: Supply[]) {
  const rows = Object.entries({ ...p.needs, ...p.edits }).map(([id, qty]) => ({
    id,
    qty,
    supply: supplies.find((s) => s.id === id),
  }));
  const complete =
    !p.missing.length &&
    rows.every((r) => !r.qty || (r.supply && r.supply.cost > 0));
  const cost = rows.reduce((sum, r) => sum + r.qty * (r.supply?.cost ?? 0), 0);
  const sales = p.order.total - p.order.delivery_fee;
  const gross = complete ? sales - cost : null;
  return {
    rows,
    cost,
    sales,
    gross,
    margin: gross !== null && sales > 0 ? (100 * gross) / sales : null,
  };
}
