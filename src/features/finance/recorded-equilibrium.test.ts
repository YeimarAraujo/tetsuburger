import { expect, it } from "vitest";
import { recordedEquilibrium } from "./recorded-equilibrium";
const rows = [
  { id: "a", amount: 200, includedInProductCost: false },
  { id: "b", amount: 100, includedInProductCost: false },
  { id: "c", amount: 30, includedInProductCost: true },
];
const saved = { a: "fixed", b: "variable" } as const;
it("usa el aporte histórico y excluye los empaques ya incluidos", () => {
  const actual = recordedEquilibrium(1000, 11, 500, false, rows, saved);
  expect(actual.result).toEqual({
    target: 500,
    orders: 6,
    contribution: 400,
    safety: 500,
  });
  expect(actual.profit).toBe(200);
});
it("conserva el resultado registrado mientras falta clasificar", () => {
  const actual = recordedEquilibrium(1000, 11, 500, false, rows, {});
  expect(actual.result).toBeNull();
  expect(actual.profit).toBe(200);
});
it("no inventa metas sin costos históricos, ventas, aporte o gastos fijos", () => {
  expect(
    recordedEquilibrium(1000, 11, 500, true, rows, saved).result,
  ).toBeNull();
  expect(recordedEquilibrium(0, 0, 0, false, rows, saved).result).toBeNull();
  expect(
    recordedEquilibrium(1000, 11, 901, false, rows, saved).result,
  ).toBeNull();
  expect(recordedEquilibrium(1000, 11, 500, false, [], {}).result).toBeNull();
});
