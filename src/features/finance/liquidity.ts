export type Movement = {
  movement_date: string;
  tipo: string;
  bolsillo: string | null;
  amount: number | string;
  ref_type?: string | null;
};

export const labels = {
  sales: "Cobros de ventas",
  purchases: "Compras pagadas",
  expenses: "Gastos pagados",
  extra: "Otros ingresos",
  withdrawals: "Retiros",
  partners: "Movimientos de socios",
  couriers: "Cobros y pagos de reparto",
  adjustments: "Ajustes y otros",
  transfers: "Diferencia de traslados internos",
};

function category(row: Movement): keyof typeof labels {
  if (row.ref_type === "socio") return "partners";
  if (row.ref_type?.startsWith("courier_")) return "couriers";
  switch (row.tipo) {
    case "VENTA_EFECTIVO":
    case "VENTA_TRANSFERENCIA": return "sales";
    case "COMPRA": return "purchases";
    case "GASTO": return "expenses";
    case "INGRESO_EXTRA": return "extra";
    case "RETIRO": return "withdrawals";
    case "TRASLADO": return "transfers";
    default: return "adjustments";
  }
}

export function cashFlow(rows: Movement[], from: string, to: string, today: string) {
  const groups = Object.keys(labels).map(key => ({
    key: key as keyof typeof labels, incoming: 0, outgoing: 0,
  }));
  let opening = 0, purchases = 0, profits = 0;
  for (const row of rows) {
    const cents = Math.round(Number(row.amount) * 100);
    if (!Number.isSafeInteger(cents)) throw new Error("Movimiento de caja inválido");
    if (row.movement_date <= today) {
      if (row.bolsillo === "COMPRAS") purchases += cents;
      else profits += cents;
    }
    if (row.movement_date < from) opening += cents;
    else if (row.movement_date <= to) {
      const key = category(row);
      const group = groups.find(g => g.key === key)!;
      if (cents > 0) group.incoming += cents;
      else group.outgoing -= cents;
    }
  }
  // Los traslados entre bases no son cobros ni pagos del negocio.
  const transfers = groups.find(g => g.key === "transfers")!;
  const difference = transfers.incoming - transfers.outgoing;
  transfers.incoming = Math.max(0, difference);
  transfers.outgoing = Math.max(0, -difference);
  const incoming = groups.reduce((sum, g) => sum + g.incoming, 0);
  const outgoing = groups.reduce((sum, g) => sum + g.outgoing, 0);
  return {
    groups: groups.filter(g => g.incoming || g.outgoing).map(g => ({
      key: g.key, incoming: g.incoming / 100, outgoing: g.outgoing / 100,
    })),
    incoming: incoming / 100, outgoing: outgoing / 100, opening: opening / 100,
    change: (incoming - outgoing) / 100, closing: (opening + incoming - outgoing) / 100,
    purchases: purchases / 100, profits: profits / 100, today,
  };
}

export type Liquidity = ReturnType<typeof cashFlow> & {
  history?: ReturnType<typeof import("./reserves").reserveHistory>;
  payable: number;
  unsettled: number;
  unavailable: boolean;
};

export function withdrawal(flow: Liquidity, verified: number, obligations: number, reserve: number) {
  if (flow.unavailable || [verified, obligations, reserve, flow.payable]
    .some(n => !Number.isFinite(n) || n < 0)) return null;
  const balance = Math.min(verified, flow.purchases + flow.profits);
  const protectedFunds = Math.max(0, flow.purchases) + flow.payable + obligations + reserve;
  return {
    limit: Math.max(0, Math.floor((Math.round(balance * 100) - Math.round(protectedFunds * 100)) / 100)),
    shortage: Math.max(0, Math.round((protectedFunds - balance) * 100) / 100),
  };
}

export type OperatingResult = { sales: number; expenses: number; cogs: number; netProfit: number };

export function reconcile(flow: Liquidity, result: OperatingResult) {
  const net = (key: keyof typeof labels) => {
    const row = flow.groups.find(g => g.key === key);
    return row ? row.incoming - row.outgoing : 0;
  };
  return [
    { label: "Cobros menos ventas registradas", amount: net("sales") - result.sales },
    { label: "Costo vendido menos compras pagadas", amount: result.cogs + net("purchases") },
    { label: "Gastos registrados menos pagos", amount: result.expenses + net("expenses") },
    ...flow.groups.filter(g => !["sales", "purchases", "expenses"].includes(g.key))
      .map(g => ({ label: labels[g.key], amount: net(g.key) })),
  ];
}
