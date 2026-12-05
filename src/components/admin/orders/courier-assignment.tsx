"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { assignCourier } from "@/features/couriers/actions";
import type { CourierOption } from "@/features/couriers/types";
import { formatCOP } from "@/lib/format";
import { Button } from "@/components/ui/button";

export function CourierAssignment({
  orderId, courierId, external, fee, couriers, disabled, onSaved,
}: {
  orderId: string;
  courierId?: string | null;
  external?: boolean;
  fee: number;
  couriers: CourierOption[];
  disabled: boolean;
  onSaved: () => Promise<void>;
}) {
  const current = couriers.find((row) => row.id === courierId);
  const [selection, setSelection] = useState(courierId ?? (external ? "external" : ""));
  const [saving, setSaving] = useState(false);
  const selected = couriers.find((row) => row.id === selection);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const result = await assignCourier({
        order: orderId, courier: selection,
      });
      if (result.error) return toast.error(result.error);
      await onSaved();
      toast.success("Asignación guardada");
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="rounded-md border p-2 text-sm">
      <summary className="cursor-pointer font-medium">
        {external ? "Servicio externo" : current ? `${current.name} · ${formatCOP(fee)} por esta entrega` : "Asignar domiciliario"}
      </summary>
      <form onSubmit={submit} className="mt-2 grid gap-2">
        <select aria-label="Domiciliario" required disabled={disabled || saving}
          className="h-9 rounded-md border bg-background px-2" value={selection}
          onChange={(event) => setSelection(event.target.value)}>
          <option value="">Selecciona un domiciliario</option>
          <option value="external">Servicio externo</option>
          {couriers.filter((row) => row.active || row.id === courierId).map((row) => (
            <option key={row.id} value={row.id} disabled={!row.active}>{row.name}{row.active ? "" : " (inactivo)"}</option>
          ))}
        </select>
        {selected && (
          <p className="text-xs text-muted-foreground">
            {fee > 0
              ? `${selected.name} recibe los ${formatCOP(fee)} del domicilio de este pedido.`
              : "El domicilio está en $0. Si acordaste un cobro, regístralo antes de entregar."}
          </p>
        )}
        <Button size="sm" variant="outline" disabled={disabled || saving || !selection || selected?.active === false}>
          {saving ? "Guardando…" : "Guardar asignación"}
        </Button>
      </form>
    </details>
  );
}
