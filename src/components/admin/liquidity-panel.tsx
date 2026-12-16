"use client";

import { BusinessStatusBadge } from "./business-status-badge";
import { ContextHelp } from "@/components/admin/context-help";

import { useState } from "react";
import { formatPaymentCOP as money } from "@/lib/format";
import { labels, reconcile, withdrawal, type Liquidity, type OperatingResult } from "@/features/finance/liquidity";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

function Line({ label, amount }: { label: string; amount: number }) {
  return <div className="flex justify-between gap-2 py-1">
    <span>{label}</span><strong className="tabular-nums">{money(amount)}</strong>
  </div>;
}

export function LiquidityPanel({ flow, result: operating }: { flow: Liquidity; result: OperatingResult }) {
  const [values, setValues] = useState(["", "", ""]);
  const [confirmed, setConfirmed] = useState(false);
  const [verified, obligations, reserve] = values.map(s =>
    /^\d{1,12}([.,]\d{1,2})?$/.test(s.trim()) ? Number(s.replace(",", ".")) : NaN);
  const result = confirmed && !(flow.unsettled > 0 && obligations === 0) ? withdrawal(flow, verified, obligations, reserve) : null;
  const cash = flow.purchases + flow.profits;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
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
      <Card>
        <CardHeader>
          <CardTitle>¿Cuánto puedo retirar hoy?</CardTitle>
          <p className="text-xs text-muted-foreground">Saldos al {flow.today} · Independiente del período seleccionado</p>
        </CardHeader>
        <CardContent className="space-y-3">
          <Line label="Saldo actual registrado" amount={cash} />
          <Line label="Base de compras protegida" amount={Math.max(0, flow.purchases)} />
          {flow.unavailable ? <p role="alert">Faltan datos de reparto. Actualiza antes de calcular el retiro.</p> : <>
            <Line label="Liquidaciones por pagar" amount={flow.payable} />
            {flow.unsettled > 0 && <p className="rounded-md bg-amber-500/10 p-2">
              Hay {flow.unsettled} entregas sin liquidar. Incluye el importe pendiente en las obligaciones o liquida esas entregas antes de calcular con cero.
            </p>}
            <p className="text-xs text-muted-foreground">Ingresa pesos sin separadores de miles. Escribe 0 si ya cubriste un concepto. Los valores solo se usan en esta consulta.</p>
            {["Efectivo contado y saldo bancario disponible", "Obligaciones pendientes adicionales", "Reserva operativa adicional"].map((label, i) => (
              <label key={label} className="grid gap-1 font-medium">
                {label}
                <Input inputMode="decimal" placeholder="COP" value={values[i]}
                  onChange={e => {
                    setConfirmed(false);
                    setValues(values.map((v, j) => i === j ? e.target.value : v));
                  }} />
                <span className="text-xs font-normal text-muted-foreground">{[
                  "Usamos el menor entre este valor y el saldo registrado.",
                  "Nómina, proveedores, impuestos y otros pagos sin descontar. Excluye las liquidaciones ya mostradas.",
                  "Dinero adicional para operar hasta el próximo cobro, aparte de la base de compras.",
                ][i]}</span>
              </label>
            ))}
            <label className="flex items-start gap-2 text-xs">
              <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
              Revisé la caja, las deudas y los próximos gastos de operación.
            </label>
            <div className="rounded-lg bg-muted/60 p-3" aria-live="polite">
              {result ? <>
                <Line label="Retiro máximo estimado" amount={result.limit} />
                {result.shortage > 0 && <Line label="Falta para cubrir reservas" amount={result.shortage} />}
              </> : "Completa y confirma los tres valores para estimar el retiro."}
            </div>
            <p className="text-xs text-muted-foreground">Es un límite de liquidez. Depende de las obligaciones informadas y no determina utilidades distribuibles.</p>
            <Button asChild variant="outline" size="sm"><a href="/admin/caja">Revisar caja y retiros</a></Button>
          </>}
        </CardContent>
      </Card>
    </div>
  );
}
