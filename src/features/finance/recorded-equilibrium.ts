import { monthlyBreakEven } from "../../lib/restaurant-metrics";

export type Classification = Record<string, "fixed" | "variable">;
export function recordedEquilibrium(
  sales: number,
  orders: number,
  cost: number,
  incomplete: boolean,
  expenses: { id: string; amount: number; includedInProductCost: boolean }[],
  saved: Classification,
) {
  let fixed = 0,
    variable = 0,
    pending = 0,
    operating = 0;
  for (const row of expenses) {
    if (row.includedInProductCost) continue;
    const cents = Math.round(row.amount * 100);
    operating += cents;
    if (saved[row.id] === "fixed") fixed += cents;
    else if (saved[row.id] === "variable") variable += cents;
    else pending++;
  }
  const contribution = sales - cost - variable / 100;
  const reason =
    !orders || sales <= 0
      ? "Se necesitan ventas netas positivas de pedidos entregados."
      : incomplete
        ? "Faltan costos históricos de ventas. El resultado registrado es provisional."
        : pending
          ? "Gastos pendientes de clasificar · " + pending
          : fixed <= 0
            ? "No hay gastos fijos positivos registrados para el mes."
            : contribution <= 0
              ? "Las ventas no cubren los costos variables. No existe un punto de equilibrio alcanzable con este margen."
              : null;
  return {
    fixed: fixed / 100,
    variable: variable / 100,
    contribution,
    reason,
    nonPositiveContribution: orders > 0 && sales > 0 && !incomplete && !pending && fixed > 0 && contribution <= 0,
    profit: sales - cost - operating / 100,
    result: reason
      ? null
      : monthlyBreakEven(sales, cost + variable / 100, fixed / 100, orders),
  };
}
