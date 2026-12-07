export interface CourierOption {
  id: string;
  name: string;
  active: boolean;
}

export function pendingDeliveryCount(days: Record<string, number> | undefined, cutoff: string) {
  return Object.entries(days ?? {}).reduce((sum, [day, count]) =>
    day <= cutoff ? sum + count : sum, 0);
}

export interface Courier extends CourierOption {
  phone: string;
  auth_user_id?: string | null;
  available?: boolean;
}

export interface CourierSettlement {
  id: string;
  closing_date: string;
  courier_name: string;
  courier_deliveries: {
    order_id: string;
    order_number: string;
    delivered_at: string;
    rate: number;
    cash: number;
    fee_paid: number;
  }[];
  courier_transactions: {
    id: string;
    kind: "PAGO" | "RENDICION" | "COMPENSACION";
    amount: number;
    method: string;
    transaction_date: string;
  }[];
}

export function settlementTotals(settlement: CourierSettlement) {
  const earned = settlement.courier_deliveries.reduce((sum, row) => sum + Math.round(Number(row.rate) * 100), 0);
  const received = settlement.courier_deliveries.reduce((sum, row) => sum + Math.round(Number(row.cash) * 100), 0);
  const directPaid = settlement.courier_deliveries.reduce((sum, row) => sum + Math.round(Number(row.fee_paid) * 100), 0);
  let paid = directPaid;
  let returned = 0;
  for (const row of settlement.courier_transactions) {
    const amount = Math.round(Number(row.amount) * 100);
    if (row.kind !== "RENDICION") paid += amount;
    if (row.kind !== "PAGO") returned += amount;
  }
  return { earned: earned / 100, received: received / 100, directPaid: directPaid / 100, payable: (earned - paid) / 100, toReturn: (received - returned) / 100 };
}
