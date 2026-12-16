import type { Movement, Liquidity } from "./liquidity";

const day = 86400000;
export function reserveHistory(rows: Movement[], today: string) {
  const weeks = Array.from({ length: 4 }, () => ({ buy: 0, run: 0 }));
  let oldest = 0;
  for (const r of rows) {
    const age = (Date.parse(today) - Date.parse(r.movement_date)) / day;
    if (
      r.ref_type === "socio" ||
      r.ref_type?.startsWith("courier_") ||
      Number(r.amount) >= 0 ||
      !["COMPRA", "GASTO"].includes(r.tipo)
    )
      continue;
    oldest = Math.max(age, oldest);
    if (age < 1 || age > 28) continue;
    const w = weeks[Math.floor((age - 1) / 7)];
    w[r.tipo === "COMPRA" ? "buy" : "run"] += Math.round(
      -Number(r.amount) * 100,
    );
  }
  const buy = Math.ceil(weeks.reduce((s, w) => s + w.buy, 0) / 400);
  const run = Math.ceil(weeks.reduce((s, w) => s + w.run, 0) / 400);
  const peak = Math.ceil(Math.max(...weeks.map((w) => w.buy + w.run)) / 100);
  return {
    buy,
    run,
    peak,
    ready:
      oldest >= 28 &&
      buy > 0 &&
      run > 0 &&
      weeks.every((w) => w.buy + w.run > 0),
  };
}

export function reservePlan(flow: Liquidity, verified: number, extra: number) {
  const h = flow.history;
  if (
    !h?.ready ||
    flow.unavailable ||
    ![verified, extra, flow.payable].every((x) => Number.isFinite(x) && x >= 0)
  )
    return null;
  const balance = Math.min(verified, flow.purchases + flow.profits);
  const stock = Math.max(flow.purchases, h.buy);
  const cushion = Math.max(0, h.peak - stock - h.run);
  const protectedTotal = stock + h.run + cushion + flow.payable + extra;
  const remaining = Math.round((balance - protectedTotal) * 100) / 100;
  const weekly = h.buy + h.run;
  const available = Math.max(0, balance - flow.payable - extra);
  return {
    stock,
    cushion,
    protectedTotal,
    limit: flow.unsettled > 0 ? null : Math.max(0, Math.floor(remaining)),
    shortage: Math.max(0, -remaining),
    coverage: Math.floor((100 * available) / weekly),
    days: Math.floor((7 * available) / weekly),
  };
}
