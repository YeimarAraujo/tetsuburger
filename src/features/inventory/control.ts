export const reasons = [
  "Vencimiento",
  "Daño o derrame",
  "Error de preparación",
  "Devolución",
  "Consumo de personal",
  "Cortesía",
  "Otra merma",
] as const;
export const foodCategories = new Set([
  "protein",
  "bakery",
  "dairy",
  "produce",
  "sauces",
  "drink",
  "food",
]);
export function conversion(unit: string, stock: string) {
  if (unit === stock) return 1;
  if (
    (unit === "kg" && stock === "gramos") ||
    (unit === "litro" && stock === "ml")
  )
    return 1000;
  if (
    (unit === "gramos" && stock === "kg") ||
    (unit === "ml" && stock === "litro")
  )
    return 0.001;
  if (unit === "docena" && stock === "unidad") return 12;
  return null;
}
export function readCount(raw?: string) {
  const text = raw?.trim().replace(",", ".");
  if (!text || !/^\d{1,9}(\.\d{1,3})?$/.test(text)) return null;
  return Number(text);
}
export function foodVariance(
  food: number | null | undefined,
  theory: number | null | undefined,
  missing: number,
  pending: number,
) {
  if (
    food == null ||
    theory == null ||
    missing ||
    pending ||
    !Number.isFinite(food)
  )
    return null;
  return Math.round((food - theory) * 100) / 100;
}

export function dailyItem(item: {
  name: string;
  purchase_category: string | null;
  daily_count?: boolean | null;
}) {
  return (
    item.daily_count ??
    (["protein", "bakery", "dairy"].includes(item.purchase_category ?? "") ||
      item.name.trim().toLowerCase() === "papas")
  );
}

export type StockCut = { key: string; value: { food: number | null } };
export function periodCuts(
  rows: StockCut[],
  from: string,
  previous: string,
  to: string,
) {
  const find = (date: string, mode: string) =>
    rows.find((r) => r.key === "stocktake:" + date + ":" + mode);
  const closing = (date: string) =>
    find(date, "closing") ?? find(date, "quick");
  const opening = find(from, "opening") ?? closing(previous);
  const end = closing(to);
  const partial = !!(
    opening?.key.endsWith(":quick") || end?.key.endsWith(":quick")
  );
  return {
    countedOpening: opening?.value.food ?? null,
    countedClosing: end?.value.food ?? null,
    partial,
    automaticOpening: !!opening && !opening.key.endsWith(":opening"),
    unvalued: !!(
      (opening && opening.value.food == null) ||
      (end && end.value.food == null)
    ),
  };
}
export function countPlan(keys: string[], day: string, previous: string) {
  const has = (date: string, mode: string) =>
    keys.includes("stocktake:" + date + ":" + mode);
  const lastFull = keys
    .filter((k) => k.endsWith(":closing") || k.endsWith(":opening"))
    .map((k) => k.split(":")[1])
    .sort()
    .at(-1);
  const weeklyDue =
    !lastFull || Date.parse(day) - Date.parse(lastFull) >= 7 * 86400000;
  const carried =
    !has(day, "opening") &&
    (has(previous, "closing") || has(previous, "quick"));
  const closed = has(day, "closing"),
    quick = has(day, "quick");
  const phase =
    closed || quick
      ? "closing"
      : !lastFull
        ? "opening"
        : weeklyDue
          ? "closing"
          : "quick";
  return { phase, weeklyDue, carried, closed, quick, lastFull };
}
