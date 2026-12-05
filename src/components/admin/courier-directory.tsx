"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { saveCourier } from "@/features/couriers/actions";
import type { Courier } from "@/features/couriers/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { UserRoundPlus } from "lucide-react";

export function CourierDirectory({ couriers, inTransit, canEdit }: {
  couriers: Courier[];
  inTransit: Record<string, number>;
  canEdit: boolean;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Equipo de reparto</h2>
      {canEdit && (
        <details className="rounded-xl border bg-card p-4">
          <summary className="cursor-pointer font-medium">
            <span className="inline-flex items-center gap-2"><UserRoundPlus className="size-4" /> Registrar domiciliario</span>
          </summary>
          <CourierForm />
        </details>
      )}
      {couriers.map((row) => (
        <details key={row.id} className="rounded-lg border bg-card p-4">
          <summary className="cursor-pointer font-medium">
            <span className="inline-flex flex-wrap items-center gap-2">
              {row.name}
              <Badge variant={row.active ? "secondary" : "outline"}>{row.active ? "Activo" : "Inactivo"}</Badge>
              {!!inTransit[row.id] && <span className="text-sm font-normal text-muted-foreground">{inTransit[row.id]} en camino</span>}
            </span>
          </summary>
          {row.phone && <p className="mt-2 text-sm">{row.phone}</p>}
          {canEdit && <CourierForm key={JSON.stringify(row)} row={row} />}
        </details>
      ))}
    </section>
  );
}

function CourierForm({ row }: { row?: Courier }) {
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setSaving(true);
    try {
      const result = await saveCourier({
        id: row?.id, name: fields.get("name"), phone: fields.get("phone"),
        active: fields.has("active"),
      });
      if (result.error) return toast.error(result.error);
      if (!row) form.reset();
      toast.success("Domiciliario guardado");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 grid gap-3 rounded-lg border p-3 sm:flex sm:flex-wrap sm:items-end">
      <label className="grid gap-1 text-sm">Nombre<Input name="name" defaultValue={row?.name} required maxLength={80} /></label>
      <label className="grid gap-1 text-sm">Teléfono<Input name="phone" type="tel" defaultValue={row?.phone} maxLength={35} /></label>
      <label className="flex h-9 items-center gap-2 text-sm">
        <input name="active" type="checkbox" defaultChecked={row?.active ?? true} /> Activo
      </label>
      <Button disabled={saving}>{saving ? "Guardando…" : row ? "Guardar cambios" : "Registrar domiciliario"}</Button>
    </form>
  );
}
