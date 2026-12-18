"use client";

import { useState, type FormEvent } from "react";
import { AssignmentPush } from "@/components/admin/push-status";
import { toast } from "sonner";
import { assignCourier, setDeliveryOffer } from "@/features/couriers/actions";
import type { CourierOption } from "@/features/couriers/types";
import { formatCOP } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function CourierAssignment({
  orderId, courierId, external, fee, couriers, disabled, onSaved, canOffer, offered,
  providerName, externalCost, customerFee,
}: {
  orderId: string;
  courierId?: string | null;
  external?: boolean;
  fee: number;
  couriers: CourierOption[];
  disabled: boolean;
  onSaved: () => Promise<void>;
  canOffer?: boolean;
  offered?: boolean;
  providerName?: string | null;
  externalCost?: number | null;
  customerFee: number;
}) {
  const current = couriers.find((row) => row.id === courierId);
  const [selection, setSelection] = useState(courierId ?? (external ? "external" : ""));
  const [saving, setSaving] = useState(false);
  const selected = couriers.find((row) => row.id === selection);

  async function toggleOffer() {
    setSaving(true);
    try {
      const result = await setDeliveryOffer({ order: orderId, open: !offered });
      if (result.error) return toast.error(result.error);
      await onSaved();
      toast.success(offered ? "Oferta retirada" : "Oferta publicada");
    } finally {
      setSaving(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const values = new FormData(event.currentTarget);
      const result = await assignCourier({
        order: orderId, courier: selection,
        ...(selection === "external" ? { provider: values.get("provider"), externalCost: values.get("cost") } : {}),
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
        {external ? (providerName ?? "Servicio externo") : current ? `${current.name} · ${formatCOP(fee)} por esta entrega` : offered ? "Oferta publicada · esperando aceptación" : "Asignar domiciliario"}
      </summary>
      {(canOffer || offered) && (
        <Button size="sm" variant="outline" type="button" className="mt-2 w-full"
          disabled={disabled || saving} onClick={() => void toggleOffer()}>
          {offered ? "Retirar oferta" : "Ofrecer a domiciliarios disponibles"}
        </Button>
      )}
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
        {selection!==courierId&&<AssignmentPush preview order={orderId} driver={selection}/>}
        {selection === "external" && (
          <div className="grid gap-2">
            <label className="grid gap-1">Proveedor <Input name="provider" required maxLength={100} defaultValue={providerName ?? ""} /></label>
            <label className="grid gap-1">Costo acordado (COP)
              <Input name="cost" required type="number" inputMode="decimal" min="0" max="9999999999.99" step="0.01"
                defaultValue={externalCost ?? ""} />
            </label>
            {externalCost != null && <p className="text-xs text-muted-foreground">
              Domicilio al cliente {formatCOP(customerFee)} · Diferencia logística {formatCOP(customerFee - externalCost)}
            </p>}
          </div>
        )}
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
