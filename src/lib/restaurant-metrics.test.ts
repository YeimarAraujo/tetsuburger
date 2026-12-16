import { expect, it } from "vitest";
import { laborExpenses, menuInsights, monthlyBreakEven, operatingCosts, percent } from "./restaurant-metrics";

it("distingue consumos, compras y costo laboral", () => {
  expect(operatingCosts(2500000, 400000, 900000, 300000, 600000))
    .toEqual({ consumption: 1000000, prime: 1600000, remaining: 900000 });
  expect(operatingCosts(100, 0, 0, 10, 0)).toBeNull();
  expect(operatingCosts(0, 1, 1, 1, 1)).toBeNull();
  expect(operatingCosts(100, 1, NaN, 1, 1)).toBeNull();
  expect(operatingCosts(100, 1, 1, 1, -5)).toBeNull();
});

it("evita porcentajes ficticios si no hay ventas", () => {
  expect(percent(0, 0)).toBe("—");
  expect(percent(10, -1)).toBe("—");
  expect(percent(12, 40)).toContain("30");
});

it("reconoce nómina y excluye gastos incluidos en recetas", () => {
  expect(laborExpenses([
    { category: {name: "Nómina"}, amount: "100" },
    { category: {name: "Seguridad social"}, amount: 20 },
    { category: {name: "Salarios"}, amount: 50, includedInProductCost: true },
    { category: null, amount: 30 },
  ])).toEqual({ amount: 120, categories: ["Nómina", "Seguridad social"] });
});

it("estima equilibrio y margen de seguridad", () => {
  expect(monthlyBreakEven(3750000, 2250000, 1200000, 150))
    .toEqual({ target: 3000000, orders: 120, contribution: 1500000, safety: 750000 });
  expect(monthlyBreakEven(100, 100, 40, 4)).toBeNull();
  expect(monthlyBreakEven(100, 80, 0, 4)).toBeNull();
  expect(monthlyBreakEven(100, 80, 11, 4)?.orders).toBe(3);
});

it("clasifica solo alternativas comparables y avisa si el aporte es negativo", () => {
  const dish = (id: string, price: number, sold30: number, category = "Hamburguesas") =>
    ({ id, price, sold30, category, cost: 10 });
  const result = menuInsights([
    dish("a", 30, 40), dish("b", 15, 40), dish("c", 30, 2), dish("d", 15, 2),
    dish("e", 9, 1), dish("f", 30, 0), dish("g", 30, 40, "Bebidas"),
  ]);
  expect(result.get("b")?.meaning).toContain("Se vende bien, pero deja menos");
  expect(result.get("c")?.meaning).toContain("Se vende poco, pero deja");
  expect(result.get("d")?.meaning).toContain("Se vende poco y deja menos");
  expect(result.get("e")?.meaning).toContain("Pierdes dinero");
  for (const item of result.values()) expect(item.action.length).toBeGreaterThan(10);
  expect([...result.values()].map(v => v.label)).toEqual([
    "Estrella", "Caballo de batalla", "Enigma", "Baja rotación y aporte", "Sin aporte positivo",
  ]);
});
