"use client";

import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { recordCourierTransaction } from "@/features/couriers/actions";
import { settlementTotals, type CourierSettlement } from "@/features/couriers/types";
import { formatPaymentCOP, formatDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

const movementLabels = {
  PAGO: "Pago al domiciliario",
  RENDICION: "Efectivo entregado al negocio",
  COMPENSACION: "Compensación de pago con efectivo",
};

export function CourierSettlementCard({ row }: { row: CourierSettlement }) {
  const [saving, setSaving] = useState(false);
  const request = useRef<{ key: string; id: string } | null>(null);
  const totals = settlementTotals(row);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const payload = {
      settlement: row.id, kind: "PAGO", amount: Number(fields.get("amount")),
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
    <Dialog>
      <article className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 sm:gap-5">
        <div className="min-w-0 flex-1">
          <p className="break-words font-semibold">{row.courier_name}</p>
          <p className="text-sm text-muted-foreground">{row.courier_deliveries.length} {row.courier_deliveries.length === 1 ? "entrega" : "entregas"} · {formatDate(`${row.closing_date}T12:00:00Z`)}</p>
        </div>
        <div className="text-right">
          <p className="font-semibold tabular-nums">{formatPaymentCOP(totals.payable)}</p>
          <p className="text-xs text-muted-foreground">{totals.payable > 0 ? "Por pagar" : "Sin saldo"}</p>
        </div>
        <DialogTrigger asChild>
          <Button size="sm" variant="outline" className="w-full sm:w-auto">Ver liquidación</Button>
        </DialogTrigger>
      </article>
      <DialogContent className="sm:max-w-xl" bodyClassName="p-5">
      <DialogHeader>
        <DialogTitle>Liquidación de {row.courier_name}</DialogTitle>
        <DialogDescription>Corte del {formatDate(`${row.closing_date}T12:00:00Z`)}</DialogDescription>
      </DialogHeader>
      <dl className="my-3 grid grid-cols-2 gap-3 rounded-lg bg-muted/60 p-3 text-sm sm:grid-cols-3">
        <div><dt className="text-muted-foreground">Total ganado</dt><dd className="font-semibold">{formatPaymentCOP(totals.earned)}</dd></div>
        <div><dt className="text-muted-foreground">Pagado</dt><dd className="font-semibold">{formatPaymentCOP(totals.earned - totals.payable)}</dd></div>
        <div><dt className="text-muted-foreground">Por pagar</dt><dd className="font-semibold">{formatPaymentCOP(totals.payable)}</dd></div>
      </dl>
      <ul className="mb-4 divide-y text-sm">
        {row.courier_deliveries.map((delivery) => (
          <li key={delivery.order_id} className="flex flex-wrap justify-between gap-x-3 py-2">
            <span>Pedido #{delivery.order_number} <span className="text-muted-foreground">· {formatDate(delivery.delivered_at)}</span></span>
            <span className="font-medium tabular-nums">{formatPaymentCOP(Number(delivery.rate))}</span>
          </li>
        ))}
      </ul>
      {row.courier_transactions.length > 0 && (
        <ul className="mb-4 space-y-1 border-t pt-3 text-sm">
          {row.courier_transactions.map((transaction) => (
            <li key={transaction.id}>
              {movementLabels[transaction.kind]} · {formatPaymentCOP(Number(transaction.amount))}
              {" · "}{transaction.method === "EFECTIVO" ? "Efectivo" : "Transferencia"}
              {" · "}{formatDate(`${transaction.transaction_date}T12:00:00Z`)}
            </li>
          ))}
        </ul>
      )}
      {totals.payable > 0 && (
        <form onSubmit={submit} className="grid gap-2 border-t pt-3 sm:flex sm:flex-wrap sm:items-end">
          <label className="grid gap-1 text-sm">Monto
            <Input name="amount" type="number" min="0.01" step="0.01" max={totals.payable} required disabled={saving} className="sm:w-28" />
          </label>
            <label className="grid gap-1 text-sm">Medio
              <select name="method" className="h-9 rounded-md border bg-background px-2">
                <option value="EFECTIVO">Efectivo</option>
                <option value="TRANSFERENCIA">Transferencia</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm">Base del pago
              <select name="pocket" className="h-9 rounded-md border bg-background px-2">
                <option value="GANANCIA">Ganancia</option>
                <option value="COMPRAS">Compras</option>
              </select>
            </label>
          <Button disabled={saving}>{saving ? "Registrando…" : "Registrar pago"}</Button>
        </form>
      )}
      </DialogContent>
    </Dialog>
  );
}
