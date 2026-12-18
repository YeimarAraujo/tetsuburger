import { it, expect } from "vitest";
import { advance, practiceOrder, impact, type PracticeDraft } from "./training";
const draft: PracticeDraft = {
  lines: [
    {
      product: { id: "burger", name: "Doble", price: 20000 },
      quantity: 2,
      addons: [
        {
          id: "cheese",
          name: "Queso",
          price: 1000,
          quantity: 2,
          target: "EACH",
          components: 2,
        },
      ],
    },
  ],
  customerName: "Demo",
  customerPhone: "",
  address: "Calle 10",
  barrio: "Centro",
  courier: "",
  deliveryType: "DOMICILIO",
  paymentMethod: "MIXTO",
  cash: 10000,
  notes: "",
  fee: 5000,
  total: 50000,
  subtotal: 48000,
  pending: false,
  subsidy: 0,
};
const recipes = [
  { source: "product:burger", item: "bread", quantity: 1 },
  { source: "addon:cheese", item: "slices", quantity: 1 },
];
const supplies = [
  { id: "bread", name: "Pan", unit: "und", cost: 1000, current_stock: 14 },
  { id: "slices", name: "Queso", unit: "und", cost: 500, current_stock: 10 },
];
const make = () => practiceOrder(draft, 1, recipes, "2026-12-17");
it("simula descuentos, mixto, adicionales por componente y cambios sin descontar stock", () => {
  const p = make();
  const before = structuredClone(supplies);
  expect(p.order).toMatchObject({
    origin: "PRUEBA",
    id: "PRUEBA-001",
    transfer_amount: 40000,
    final_adjustment: -3000,
  });
  expect(p.needs).toEqual({ bread: 2, slices: 8 });
  expect(impact(p, supplies)).toMatchObject({
    sales: 45000,
    cost: 6000,
    gross: 39000,
  });
  expect(impact({ ...p, edits: { slices: 0 } }, supplies).cost).toBe(2000);
  expect(supplies).toEqual(before);
  expect(p.needs.slices).toBe(8);
});
it("exige domi para despachar y no reabre entregas ni cancelaciones", () => {
  const ready = advance(advance(advance(make())));
  expect(ready.order.status).toBe("LISTO");
  expect(advance(ready)).toBe(ready);
  const sent = advance({ ...ready, courier: "demo" });
  expect(sent.order.status).toBe("EN_CAMINO");
  const delivered = advance(sent);
  expect(delivered.order.status).toBe("ENTREGADO");
  expect(advance(delivered)).toBe(delivered);
  expect(
    advance({ ...sent, order: { ...sent.order, status: "CANCELADO" } }).order
      .status,
  ).toBe("CANCELADO");
});
it("una recogida omite el reparto y no inventa margen sin receta", () => {
  let p = practiceOrder(
    { ...draft, deliveryType: "RECOGIDA", fee: 0 },
    2,
    [],
    "2026-12-17",
  );
  for (let i = 0; i < 4; i++) p = advance(p);
  expect(p.order.status).toBe("ENTREGADO");
  expect(impact(p, supplies).gross).toBeNull();
});
