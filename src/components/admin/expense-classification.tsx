"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { ContextHelp } from "./context-help";
import { formatCOP } from "@/lib/format";
import { saveClassification } from "@/features/finance/equilibrium-actions";
import type { Classification } from "@/features/finance/recorded-equilibrium";

export function ExpenseClassification({
  month,
  version,
  initial,
  rows,
}: {
  month: string;
  version: string | null;
  initial: Classification;
  rows: { id: string; concept: string; expense_date: string; amount: number }[];
}) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  return (
    <section className="rounded-2xl border bg-card p-4">
      <div className="flex items-center gap-2">
        <h2 className="font-semibold">Clasificar gastos del mes</h2>
        <ContextHelp label="Tipos de gasto">
          Fijo si el importe no depende del volumen vendido, como el arriendo.
          Variable si depende de las ventas, como una comisión por pedido. Se
          excluyen los gastos ya incluidos en el costo vendido.
        </ContextHelp>
      </div>
      {rows.map((row) => (
        <label
          key={row.id}
          className="flex flex-wrap items-center justify-between gap-3 border-b py-3 text-sm"
        >
          <span className="flex-1 min-w-40">
            {row.concept}
            <small className="block text-muted-foreground">
              {row.expense_date} · {formatCOP(row.amount)}
            </small>
          </span>
          <select
            disabled={busy}
            className="rounded-lg border bg-background p-2"
            value={values[row.id] ?? ""}
            onChange={(e) => {
              const next = { ...values };
              if (e.target.value)
                next[row.id] = e.target.value as "fixed" | "variable";
              else delete next[row.id];
              setValues(next);
            }}
          >
            <option value="">Sin clasificar</option>
            <option value="fixed">Fijo</option>
            <option value="variable">Variable</option>
          </select>
        </label>
      ))}
      {error && <p role="alert">{error}</p>}
      <Button
        className="mt-4"
        disabled={busy}
        onClick={() =>
          start(async () => {
            try {
              setError(
                (await saveClassification(month, version, values)) ?? "",
              );
            } catch {
              setError("No se pudo confirmar el guardado.");
            }
          })
        }
      >
        {busy ? "Guardando…" : "Guardar y calcular"}
      </Button>
    </section>
  );
}
