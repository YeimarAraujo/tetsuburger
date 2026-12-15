import { expect, it } from "vitest";
import { cashFlow, reconcile, withdrawal, type Movement } from "./liquidity";

const today = "2026-12-14";
const row = (tipo: string, amount: number, date = today, bolsillo = "GANANCIA"): Movement =>
  ({ tipo, amount, movement_date: date, bolsillo, ref_type: null });
const flow = {
  ...cashFlow([
    row("INGRESO_EXTRA", 500, "2026-12-01", "COMPRAS"),
    row("VENTA_EFECTIVO", 200.5),
    row("GASTO", -20.25),
    row("TRASLADO", -50),
    row("TRASLADO", 50, today, "COMPRAS"),
    row("RETIRO", -1000, "2026-12-15"),
  ], today, today, today),
  payable: 30, unsettled: 0, unavailable: false,
};

it("concilia apertura y cierre sin inflar las entradas por traslados", () => {
  expect(flow).toMatchObject({ opening: 500, incoming: 200.5, outgoing: 20.25,
    change: 180.25, closing: 680.25, purchases: 550, profits: 130.25 });
});

it("separa el corte histórico del saldo actual", () => {
  const rows = [row("VENTA_EFECTIVO", 100), row("RETIRO", -40, "2026-12-15")];
  expect(cashFlow(rows, today, today, "2026-12-15")).toMatchObject({ closing: 100, profits: 60 });
});

it("protege compras, reparto, deudas y reserva sin exceder los fondos verificados", () => {
  expect(withdrawal(flow, 900, 10, 20)?.limit).toBe(70);
  expect(withdrawal(flow, 620, 10, 20)?.limit).toBe(10);
  expect(withdrawal(flow, 500, 10, 20)).toEqual({ limit: 0, shortage: 110 });
  expect(withdrawal({ ...flow, purchases: -50 }, 800, 0, 0)?.limit).toBe(50);
});

it("no sugiere retiros con información inválida o incompleta", () => {
  expect(withdrawal(flow, NaN, 0, 0)).toBeNull();
  expect(withdrawal(flow, 900, -1, 0)).toBeNull();
  expect(withdrawal({ ...flow, unavailable: true }, 900, 0, 0)).toBeNull();
});

it("explica el flujo a partir del resultado operativo", () => {
  const result = { sales: 220, cogs: 75, expenses: 30, netProfit: 115 };
  const adjustments = reconcile(flow, result);
  expect(adjustments.reduce((sum, row) => sum + row.amount, result.netProfit)).toBe(flow.change);
});
