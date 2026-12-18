"use client";

import { BusinessStatusBadge } from "./business-status-badge";
import { ContextHelp } from "@/components/admin/context-help";

import {ReservePanel} from "./reserve-panel";
import { formatPaymentCOP as money } from "@/lib/format";
import { labels, reconcile,  type Liquidity, type OperatingResult } from "@/features/finance/liquidity";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

function Line({ label, amount }: { label: string; amount: number }) {
  return <div className="flex justify-between gap-2 py-1">
    <span>{label}</span><strong className="tabular-nums">{money(amount)}</strong>
  </div>;
}

export function LiquidityPanel({ flow, result: operating }: { flow: Liquidity; result: OperatingResult }) {
  return (
    <div className="grid min-w-0 gap-4">
      <div className="max-w-sm">
        <ReservePanel flow={flow} compact />
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between gap-2">Flujo de efectivo del período <ContextHelp label="Movimientos incluidos" explanation={"Entradas de " + money(flow.incoming) + " menos salidas de " + money(flow.outgoing) + " = " + money(flow.change) + ". Se excluyen traslados compensados."}>Es el cambio en el dinero de caja y bancos durante el período, según la fecha de cada movimiento.</ContextHelp></CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <BusinessStatusBadge status={{
            tone: flow.change < 0 ? "attention" : flow.change > 0 ? "positive" : "neutral",
            label: flow.change < 0 ? "Caja en descenso" : flow.change > 0 ? "Caja en aumento" : "Caja estable",
            title: "Cambio de caja en el período",
            detail: money(flow.opening) + " al inicio y " + money(flow.closing) + " al cierre.",
            action: "Compara cobros, compras pagadas y retiros con los movimientos del banco.",
          }} />
          <Line label="Saldo inicial" amount={flow.opening} />
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs tabular-nums sm:text-sm">
              <thead><tr className="text-muted-foreground"><th className="text-left">Concepto</th><th>Entradas</th><th>Salidas</th></tr></thead>
              <tbody>{flow.groups.map(row => (
                <tr key={row.key} className="border-b">
                  <td className="py-2 text-left">{labels[row.key]}</td>
                  <td className="pl-2">{row.incoming ? money(row.incoming) : "—"}</td>
                  <td className="pl-2">{row.outgoing ? money(row.outgoing) : "—"}</td>
                </tr>
              ))}</tbody>
              <tfoot><tr><th className="pt-2 text-left">Total</th><th>{money(flow.incoming)}</th><th>{money(flow.outgoing)}</th></tr></tfoot>
            </table>
          </div>
          <div className="space-y-2 rounded-2xl border border-emerald-600/15 bg-emerald-500/5 p-4 tabular-nums">
            <Line label="Flujo neto" amount={flow.change} />
            <Line label="Saldo final" amount={flow.closing} />
          </div>
          <details>
            <summary className="cursor-pointer font-medium">Comparar utilidad y caja</summary>
            <div className="mt-2 text-xs">
              <Line label="Utilidad registrada" amount={operating.netProfit} />
              {reconcile(flow, operating).map(row => <Line key={row.label} {...row} />)}
              <Line label="Flujo neto conciliado" amount={flow.change} />
              <p className="mt-2 text-muted-foreground">Las compras afectan la caja al pagarse. La utilidad descuenta el costo de los productos vendidos. Los retiros, aportes y ajustes también cambian el saldo.</p>
            </div>
          </details>
        </CardContent>
      </Card>

    </div>
  );
}
