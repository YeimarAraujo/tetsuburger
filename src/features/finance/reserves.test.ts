import { it, expect } from "vitest";
import { reserveHistory, reservePlan } from "./reserves";
import { cashFlow } from "./liquidity";

const day = "2026-12-16";
const rows = ["2026-12-15", "2026-12-08", "2026-12-01", "2026-11-18"].flatMap(
  (movement_date, i) => [
    {
      movement_date,
      tipo: "COMPRA",
      amount: -[726900, 1365900, 1138900, 1917073.5][i],
      bolsillo: "COMPRAS",
    },
    {
      movement_date,
      tipo: "GASTO",
      amount: -[268000, 220000, 521000, 216400][i],
      bolsillo: "GANANCIA",
    },
  ],
);
const history = reserveHistory(rows, day);
const flow = {
  ...cashFlow([], day, day, day),
  history,
  profits: 150000,
  purchases: 424700,
  payable: 0,
  unavailable: false,
  unsettled: 0,
};
it("protege el pico de cuatro semanas sin sumar dos veces la base", () => {
  expect(history).toEqual({
    ready: true,
    buy: 1287194,
    run: 306350,
    peak: 2133474,
  });
  expect(reservePlan(flow, 574700, 0)).toMatchObject({
    limit: 0,
    shortage: 1558774,
    cushion: 539930,
  });
});
it("respeta la base mayor, el saldo menor, obligaciones y liquidaciones", () => {
  const f = { ...flow, profits: 1000000, purchases: 2200000, payable: 10000 };
  expect(reservePlan(f, 3000000, 100000)).toMatchObject({
    limit: 383650,
    cushion: 0,
  });
  expect(reservePlan(f, 4000000, 100000)?.limit).toBe(583650);
});
it("omite retiros, traslados, socios, reparto, hoy y pagos antiguos", () => {
  const extra = [
    "RETIRO",
    "TRASLADO",
    "COMPRA",
    "GASTO",
    "GASTO",
    "COMPRA",
  ].map((tipo, i) => ({
    ...rows[0],
    tipo,
    ref_type: [null, null, "socio", "courier_payment", null, null][i],
    movement_date: [day, "2026-11-17"][i - 4] ?? "2026-12-10",
  }));
  expect(reserveHistory([...rows, ...extra], day)).toEqual(history);
});
it("sin datos válidos no hay límite", () => {
  expect(
    reservePlan(
      { ...flow, history: reserveHistory(rows.slice(0, 4), day) },
      5000000,
      0,
    ),
  ).toBeNull();
  expect(reservePlan({ ...flow, unavailable: true }, 5000000, 0)).toBeNull();
  expect(reservePlan({ ...flow, unsettled: 1 }, 5000000, 0)?.limit).toBeNull();
  expect(reservePlan(flow, NaN, 0)).toBeNull();
});
