import { it, expect } from "vitest";
import { kitchenCheck, stockCheck } from "./diagnostics";
const c = {
  staff: 100,
  courtesy: 30,
  loss: 150,
  missing: 0,
  theory: 800,
  estimate: false,
};
it("separa cada salida una vez", () => {
  expect(kitchenCheck(1000, c, 0, false)).toMatchObject({
    waste: 20,
    commercial: 850,
    gap: 50,
    ok: false,
  });
  expect(kitchenCheck(950, c, 0, false).ok).toBe(true);
});
it("evita confirmar datos insuficientes o imposibles", () => {
  for (const result of [
    kitchenCheck(950, c, 1, false),
    kitchenCheck(10, c, 0, false),
    kitchenCheck(950, null, 0, false),
    kitchenCheck(950, { ...c, missing: 1 }, 0, false),
  ])
    expect(result.gap).toBeNull();
  expect(kitchenCheck(950, c, 0, true).ok).toBe(false);
});
it("prioriza validar el stock antes de sugerir compras", () => {
  expect(stockCheck(0, false, true, 32)[2]).toBe("Conteo físico");
  expect(stockCheck(0, true, false, 3)[0]).toBe("Reponer");
});
