import { it, expect } from "vitest";
import { conversion, foodVariance, readCount } from "./control";
import { initialKitchenValues } from "../finance/kitchen-period";

it("distingue conteo pendiente, cero y cantidades fraccionarias", () => {
  expect(readCount("")).toBeNull();
  expect(readCount("0")).toBe(0);
  expect(readCount("1,025")).toBe(1.025);
  expect(readCount("-1")).toBeNull();
  expect(readCount("0.0001")).toBeNull();
});
it("convierte peso y volumen y pide factor para presentaciones", () => {
  expect(conversion("kg", "gramos")).toBe(1000);
  expect(conversion("ml", "litro")).toBe(0.001);
  expect(conversion("paquete", "unidad")).toBeNull();
});
it("no calcula desviaciones con faltantes ni duplica mermas", () => {
  expect(foodVariance(501, 400, 0, 0)).toBe(101);
  expect(foodVariance(401, 400, 1, 0)).toBeNull();
  expect(foodVariance(401, 400, 0, 1)).toBeNull();
  expect(foodVariance(null, 400, 0, 0)).toBeNull();
});
it("prefiere el conteo confirmado incluso con inventario final cero", () => {
  expect(
    initialKitchenValues(
      {
        current: null,
        version: null,
        previousClosing: 5,
        recent: [],
        unavailable: false,
        countedOpening: 12,
        countedClosing: 0,
      },
      null,
    ),
  ).toEqual(["12", "", "0", "", ""]);
});
