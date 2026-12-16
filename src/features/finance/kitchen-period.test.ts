import { expect, it } from "vitest";
import { initialKitchenValues, kitchenPeriodSchema, parseKitchenNumber, periodKey, recentKitchenPeriods } from "./kitchen-period";
import { operatingCosts } from "../../lib/restaurant-metrics";

const period = { from: "2026-11-01", to: "2026-11-30", opening: 100, closing: 80,
  labor: 200, purchases: 500, hours: 25.5 };
const history = { current: period, version: "test", previousClosing: 90, recent: [], unavailable: false };

it("conserva los doce más recientes y distingue borradores de períodos sin horas opcionales", () => {
  const rows = Array.from({ length: 13 }, (_, i) => {
    const from = "2026-11-" + String(i + 1).padStart(2, "0");
    return { key: periodKey(from, period.to), value: {
      ...period, from, closing: i === 1 ? null : 0, hours: null,
    } };
  });
  const recent = recentKitchenPeriods(rows);
  expect(recent).toHaveLength(12);
  expect(recent[0]).toEqual({ from: period.from, to: period.to, draft: false });
  expect(recent[1].draft).toBe(true);
  expect(recent.at(-1)?.from).toBe("2026-11-12");
});

it("recupera el período sin sustituir valores confirmados por sugerencias", () => {
  const values = initialKitchenValues(history, 400);
  expect(values).toEqual(["100", "500", "80", "200", "25.5"]);
  const [initial, bought, final, payroll] = values.map(Number);
  expect(operatingCosts(1000, initial, bought, final, payroll))
    .toEqual({ consumption: 520, prime: 720, remaining: 280 });
});

it("sugiere el cierre anterior y la nómina solo en un período nuevo", () => {
  expect(initialKitchenValues({ ...history, current: null }, 250)).toEqual(["90", "", "", "250", ""]);
  expect(initialKitchenValues({ ...history, current: { ...period, opening: 0, labor: null } }, 250))
    .toEqual(["0", "500", "80", "", "25.5"]);
  expect(periodKey(period.from, period.to)).not.toBe(periodKey("2026-11-02", period.to));
});

it("acepta borradores y distingue los campos vacíos de cero", () => {
  expect(parseKitchenNumber("")).toBeNull();
  expect(parseKitchenNumber("0")).toBe(0);
  expect(parseKitchenNumber("12,25")).toBe(12.25);
  expect(parseKitchenNumber("1.000")).toBeNaN();
  expect(kitchenPeriodSchema.safeParse({ ...period, closing: null, hours: null }).success).toBe(true);
});

it.each([{ hours: -1 }, { hours: 2.555 }, { opening: Infinity }, { from: "2026-12-01" },
  { to: "2026-11-31" }, { closing: 601 }, { closing: null, opening: null, labor: null, hours: null, purchases: null }])(
  "rechaza datos inconsistentes %j", changes => {
    expect(kitchenPeriodSchema.safeParse({ ...period, ...changes }).success).toBe(false);
  },
);
