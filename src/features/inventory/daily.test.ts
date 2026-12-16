import { it, expect } from "vitest";
import { countPlan, periodCuts, dailyItem } from "./control";
const today = "2026-12-17",
  previous = "2026-12-16";
const cut = (day: string, phase: string, food: number | null = 10) => ({
  key: "stocktake:" + day + ":" + phase,
  value: { food },
});
it("no toma un reinicio como apertura", () => {
  expect(countPlan([], today, previous).phase).toBe("opening");
});
it("arrastra el cierre de ayer sin convertirlo en conteo físico", () => {
  const result = periodCuts(
    [cut(previous, "quick"), cut(today, "closing")],
    today,
    previous,
    today,
  );
  expect(result).toMatchObject({
    partial: true,
    automaticOpening: true,
    countedOpening: 10,
    countedClosing: 10,
  });
});
it("prefiere el cierre completo del mismo día incluso si da cero", () => {
  const rows = [
    cut(previous, "quick"),
    cut(previous, "closing", 0),
    cut(today, "quick"),
    cut(today, "closing", 20),
  ];
  expect(periodCuts(rows, today, previous, today)).toMatchObject({
    partial: false,
    countedOpening: 0,
    countedClosing: 20,
  });
});
it("no usa un cierre de otro día y respeta una apertura física", () => {
  expect(
    periodCuts([cut("2026-12-14", "closing")], today, previous, today)
      .countedOpening,
  ).toBeNull();
  expect(
    periodCuts(
      [cut(previous, "quick"), cut(today, "opening", 5)],
      today,
      previous,
      today,
    ).countedOpening,
  ).toBe(5);
});
it("indica el control semanal cada siete días", () => {
  const keys = [cut("2026-12-10", "opening").key, cut(previous, "quick").key];
  expect(countPlan(keys, today, previous)).toMatchObject({
    weeklyDue: true,
    phase: "closing",
    carried: true,
  });
  expect(countPlan([cut(previous, "closing").key], today, previous).phase).toBe(
    "quick",
  );
});
it("excluye empaques y respeta la configuración individual", () => {
  expect(dailyItem({ name: "Papas", purchase_category: "food" })).toBe(true);
  expect(
    dailyItem({ name: "Empaque papas", purchase_category: "packaging" }),
  ).toBe(false);
  expect(
    dailyItem({
      name: "Carne",
      purchase_category: "protein",
      daily_count: false,
    }),
  ).toBe(false);
  expect(
    dailyItem({
      name: "Salsa",
      purchase_category: "sauces",
      daily_count: true,
    }),
  ).toBe(true);
});
