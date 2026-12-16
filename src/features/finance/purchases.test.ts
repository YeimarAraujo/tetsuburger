import { it, expect } from "vitest";
import { summarizePurchases, netPurchases, type Purchase } from "./purchases";

function row(category: string | null, total: number): Purchase {
  return { id: "a", description: "Compra", record_date: "2026-12-16", total_cost: total,
    purchase_category: category, classified_at: null, food_amount: null, packaging_amount: null };
}

it("separa los alimentos de empaques, desechables y compras sin clasificar", () => {
  expect(summarizePurchases([
    row("protein", 125.15), row("drink", 10.55), row("disposable", 2), row("packaging", 5),
    row("cleaning", 15), row(null, 20), row("unknown", 7),
  ])).toEqual({ food: 135.7, packaging: 5, disposable: 2, other: 15, pending: 27, count: 2 });
});

it("reparte una factura mixta sin duplicar el total", () => {
  const bill = { ...row("mixed", 100), food_amount: 60, packaging_amount: 25 };
  expect(summarizePurchases([bill])).toEqual({
    food: 60, packaging: 25, disposable: 0, other: 15, pending: 0, count: 0,
  });
  expect(summarizePurchases([{ ...bill, food_amount: 95 }]).pending).toBe(100);
});

it("admite devoluciones y ajustes con centavos", () => {
  expect(netPurchases(100.3, -20.1)).toBe(80.2);
  expect(netPurchases(100.1, 0.2)).toBe(100.3);
});
