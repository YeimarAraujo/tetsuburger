import { describe, expect, it } from "vitest";
import { calculateDeliveryPrice, ratePlanSchema } from "./pricing";

const days = [0, 1, 2, 3, 4, 5, 6];
const input = {
  base_fee: 4000,
  included_meters: 2000,
  step_meters: 1000,
  step_fee: 1000,
  maximum_meters: 7000,
  rounding_step: 100,
  quote_minutes: 10,
  time_rules: [
    { start: 1260, end: 1320, days, surcharge: 500 },
    { start: 1320, end: 0, days, surcharge: 1000 },
  ],
};
const plan = ratePlanSchema.parse(input);
const normal = { mode: "NORMAL", amount: 0 } as const;
const date = (value: string) => new Date(`2026-12-05T${value}:00-05:00`);

describe("tarifa de domicilio", () => {
  it.each([
    [500, 4000], [1999, 4000], [2000, 4000], [2001, 5000], [3000, 5000],
    [3001, 6000], [4200, 7000], [5500, 8000], [7000, 9000],
  ])("mantiene precisión de metros (%i m, %i COP)", (distance, fee) => {
    expect(calculateDeliveryPrice(plan, normal, distance, date("20:00"))).toMatchObject({ status: "QUOTED", fee });
  });
  it.each([7001, -1, NaN, Infinity, 3000.1])("deriva a cotización manual para %s m", (distance) => {
    expect(calculateDeliveryPrice(plan, normal, distance, date("20:00"))).toEqual({ status: "MANUAL_REQUIRED" });
  });
  it.each([["20:59", 6000], ["21:00", 6500], ["21:59", 6500], ["22:00", 7000]])(
    "respeta los límites de la franja según Bogotá (%s)", (time, fee) => {
      expect(calculateDeliveryPrice(plan, normal, 3600, date(time))).toMatchObject({ fee });
    },
  );
  it("aplica la franja de madrugada al día en que empezó y solo aplica la prioridad mayor", () => {
    const overnight = ratePlanSchema.parse({
      ...input,
      time_rules: [
        { start: 1320, end: 120, days: [5], surcharge: 500, priority: 1 },
        { start: 0, end: 60, days: [6], surcharge: 1000, priority: 2 },
      ],
    });
    expect(calculateDeliveryPrice(overnight, normal, 3000, date("00:15"))).toMatchObject({ fee: 6000 });
    expect(calculateDeliveryPrice(overnight, normal, 3000, date("01:00"))).toMatchObject({ fee: 5500 });
    expect(calculateDeliveryPrice(overnight, normal, 3000, date("02:00"))).toMatchObject({ fee: 5000 });
  });
  it("rechaza intervalos inválidos, desbordamientos y reglas con prioridad ambigua", () => {
    expect(ratePlanSchema.safeParse({ ...input, step_meters: 0 }).success).toBe(false);
    expect(ratePlanSchema.safeParse({ ...input, step_meters: 1, step_fee: 1_000_000 }).success).toBe(false);
    expect(ratePlanSchema.safeParse({ ...input, time_rules: [input.time_rules[0], input.time_rules[0]] }).success).toBe(false);
  });
  it("aplica cobertura, tarifas de barrio y redondeo comercial", () => {
    expect(calculateDeliveryPrice(plan, { mode: "FIXED", amount: 7025 }, 3000, date("21:00"))).toMatchObject({ fee: 7600 });
    expect(calculateDeliveryPrice(plan, { mode: "SURCHARGE", amount: 675 }, 3000, date("20:00"))).toMatchObject({ fee: 5700 });
    expect(calculateDeliveryPrice(plan, { mode: "BLOCKED", amount: 0 }, 3000, date("20:00"))).toEqual({ status: "BLOCKED" });
    expect(calculateDeliveryPrice(plan, { mode: "FIXED", amount: 7000 }, 7001, date("20:00"))).toEqual({ status: "MANUAL_REQUIRED" });
  });
});
