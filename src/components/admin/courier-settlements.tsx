"use client";

import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { recordCourierTransaction } from "@/features/couriers/actions";
import { settlementTotals, type CourierSettlement } from "@/features/couriers/types";
import { formatCOP, formatDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const movementLabels = {
  PAGO: "Pago al domiciliario",
  RENDICION: "Efectivo entregado al negocio",
  COMPENSACION: "Compensación de pago con efectivo",
};

export function CourierSettlementCard({ row }: { row: CourierSettlement }) {
  const [kind, setKind] = useState<keyof typeof movementLabels>("PAGO");
  const [saving, setSaving] = useState(false);
  const request = useRef<{ key: string; id: string } | null>(null);
  const totals = settlementTotals(row);
  const limit = kind === "PAGO" ? totals.payable : kind === "RENDICION" ? totals.toReturn :
    Math.min(totals.payable, totals.toReturn);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const payload = {
      settlement: row.id, kind, amount: Number(fields.get("amount")),
      method: fields.get("method") ?? "EFECTIVO", pocket: fields.get("pocket") ?? "GANANCIA",
    };
    const key = JSON.stringify(payload);
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    setSaving(true);
    try {
      const result = await recordCourierTransaction({ ...payload, id: request.current.id });
      if (result.error) return toast.error(result.error);
      request.current = null;
      form.reset();
      toast.success("Movimiento registrado");
    } catch {
      toast.error("No se pudo confirmar el movimiento. Reintenta con los mismos datos.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="rounded-lg border bg-card p-4">
      <summary className="cursor-pointer font-semibold">
        {row.courier_name} · {row.courier_deliveries.length} entregas
        <span className="block text-sm font-normal text-muted-foreground sm:inline">
          {" · "}{formatDate(`${row.closing_date}T12:00:00Z`)}
        </span>
        <span className="block pt-1 text-sm font-normal text-muted-foreground">
          {formatCOP(totals.payable)} por pagar · {formatCOP(totals.toReturn)} por rendir
        </span>
      </summary>
      <dl className="my-3 grid grid-cols-2 gap-3 rounded-lg bg-muted/60 p-3 text-sm sm:grid-cols-3">
        <div><dt className="text-muted-foreground">Total ganado</dt><dd className="font-semibold">{formatCOP(totals.earned)}</dd></div>
        <div><dt className="text-muted-foreground">Domicilios ya cobrados</dt><dd className="font-semibold">{formatCOP(totals.directPaid)}</dd></div>
        <div><dt className="text-muted-foreground">Efectivo para el negocio</dt><dd className="font-semibold">{formatCOP(totals.received)}</dd></div>
      </dl>
      <ul className="mb-4 space-y-1 text-sm">
        {row.courier_deliveries.map((delivery) => (
          <li key={delivery.order_id}>
            Pedido #{delivery.order_number} · {formatDate(delivery.delivered_at)} · Domicilio {formatCOP(Number(delivery.rate))}
            {" · "}Para el negocio {formatCOP(Number(delivery.cash))}
            {Number(delivery.fee_paid) > 0 && ` · Ya cobró ${formatCOP(Number(delivery.fee_paid))}`}
          </li>
        ))}
      </ul>
      {row.courier_transactions.length > 0 && (
        <ul className="mb-4 space-y-1 border-t pt-3 text-sm">
          {row.courier_transactions.map((transaction) => (
            <li key={transaction.id}>
              {movementLabels[transaction.kind]} · {formatCOP(Number(transaction.amount))}
              {" · "}{transaction.method === "EFECTIVO" ? "Efectivo" : "Transferencia"}
              {" · "}{formatDate(`${transaction.transaction_date}T12:00:00Z`)}
            </li>
          ))}
        </ul>
      )}
      {(totals.payable > 0 || totals.toReturn > 0) && (
        <form onSubmit={submit} className="grid gap-2 border-t pt-3 sm:flex sm:flex-wrap sm:items-end">
          <label className="grid gap-1 text-sm">Movimiento
            <select className="h-9 rounded-md border bg-background px-2" value={kind} disabled={saving}
              onChange={(event) => setKind(event.target.value as keyof typeof movementLabels)}>
              {Object.entries(movementLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm">Monto
            <Input name="amount" type="number" min="0.01" step="0.01" max={limit} required disabled={saving || limit <= 0} />
          </label>
          {kind === "PAGO" && (
            <label className="grid gap-1 text-sm">Medio
              <select name="method" className="h-9 rounded-md border bg-background px-2">
                <option value="EFECTIVO">Efectivo</option>
                <option value="TRANSFERENCIA">Transferencia</option>
              </select>
            </label>
          )}
          {kind !== "RENDICION" && (
            <label className="grid gap-1 text-sm">Base del pago
              <select name="pocket" className="h-9 rounded-md border bg-background px-2">
                <option value="GANANCIA">Ganancia</option>
                <option value="COMPRAS">Compras</option>
              </select>
            </label>
          )}
          <Button disabled={saving || limit <= 0}>{saving ? "Registrando…" : "Registrar"}</Button>
        </form>
      )}
    </details>
  );
}
