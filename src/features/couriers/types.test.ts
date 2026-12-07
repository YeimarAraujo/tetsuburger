import { describe, expect, it } from "vitest";
import { pendingDeliveryCount, settlementTotals, type CourierSettlement } from "./types";

it("incluye las entregas pendientes hasta el día de corte inclusive", () => {
  const days = { "2026-12-04": 2, "2026-12-05": 3, "2026-12-06": 1 };
  expect(pendingDeliveryCount(days, "2026-12-05")).toBe(5);
  expect(pendingDeliveryCount(undefined, "2026-12-05")).toBe(0);
});

describe("settlementTotals", () => {
  it("descuenta los pagos y las rendiciones de sus respectivos saldos", () => {
    const row: CourierSettlement = {
      id: "settlement",
      closing_date: "2026-11-30",
      courier_name: "Ana",
      courier_deliveries: [
        { order_id: "a", order_number: "1", delivered_at: "", rate: 6000, cash: 20000, fee_paid: 6000 },
        { order_id: "b", order_number: "2", delivered_at: "", rate: 7000.25, cash: 0, fee_paid: 0 },
      ],
      courier_transactions: [
        { id: "a", kind: "PAGO", amount: 1000.10, method: "TRANSFERENCIA", transaction_date: "" },
        { id: "b", kind: "RENDICION", amount: 10000, method: "EFECTIVO", transaction_date: "" },
        { id: "c", kind: "COMPENSACION", amount: 3500, method: "EFECTIVO", transaction_date: "" },
      ],
    };

    expect(settlementTotals(row)).toEqual({
      earned: 13000.25,
      received: 20000,
      directPaid: 6000,
      payable: 2500.15,
      toReturn: 6500,
    });
  });
});
