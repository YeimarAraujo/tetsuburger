"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { prepareCourierSettlements } from "@/features/couriers/actions";

export function CourierSettlementCutoff({ today }: { today: string }) {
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
      <label className="grid gap-1 text-sm">
        Incluir entregas hasta
        <Input name="date" type="date" defaultValue={today} max={today} required disabled={saving} />
      </label>
      <Button disabled={saving}>{saving ? "Generando…" : "Generar liquidaciones"}</Button>
    </form>
  );
}
