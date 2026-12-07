"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { prepareCourierSettlements } from "@/features/couriers/actions";
import { pendingDeliveryCount } from "@/features/couriers/types";

export function CourierSettlementCutoff({ today, couriers, counts }: {
  today: string;
  couriers: { id: string; name: string }[];
  counts: Record<string, Record<string, number>> | null;
}) {
  const [cutoff, setCutoff] = useState(today);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const date = String(new FormData(event.currentTarget).get("date") ?? "");
    setSaving(true);
    try {
      const result = await prepareCourierSettlements(date);
      if (result.error) return toast.error(result.error);
      toast.success("Liquidaciones actualizadas");
    } catch {
      toast.error("No se pudo confirmar la actualización. Intenta de nuevo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <div className="basis-full">
        <p className="font-medium">Entregas pendientes de liquidar</p>
        {counts && cutoff ? (
          <ul className="grid gap-x-4 text-sm sm:grid-cols-2">
            {couriers.map(({ id, name }) => {
              const count = pendingDeliveryCount(counts[id], cutoff);
              return <li key={id}>{name} · {count} {count === 1 ? "entrega" : "entregas"}</li>;
            })}
          </ul>
        ) : <p className="text-sm">{counts ? "Escoge una fecha." : "No se pudo cargar el conteo de entregas."}</p>}
      </div>
      <label className="grid gap-1 text-sm">
        Incluir entregas hasta
        <Input name="date" type="date" value={cutoff} onChange={(event) => setCutoff(event.target.value)} max={today} required disabled={saving} />
      </label>
      <Button disabled={saving}>{saving ? "Generando…" : "Generar liquidaciones"}</Button>
    </form>
  );
}
