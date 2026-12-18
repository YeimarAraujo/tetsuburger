"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { setDeliveryProvider } from "@/features/delivery/provider-settings";

const providers = [
  { key: "delivery_live_tracking_enabled", label: "GPS durante el turno" },
  { key: "delivery_push_enabled", label: "Avisos de pedidos · Android y web" },
] as const;

type ProviderKey = typeof providers[number]["key"];

export function DeliveryProviderControls({ tracking, push }: { tracking: boolean; push: boolean }) {
  const [saving, setSaving] = useState<ProviderKey | null>(null);
  const states = { delivery_live_tracking_enabled: tracking, delivery_push_enabled: push };

  async function toggle(key: ProviderKey) {
    setSaving(key);
    try {
      const result = await setDeliveryProvider({ key, enabled: !states[key] });
      if (result.error) toast.error(result.error);
      else toast.success("Configuración guardada");
    } catch {
      toast.error("No se pudo guardar la configuración de reparto.");
    } finally {
      setSaving(null);
    }
  }

  return (
    <Dialog>
      <DialogTrigger asChild><Button size="sm" variant="outline">Servicios de la app</Button></DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Servicios de la app</DialogTitle>
          <DialogDescription>Controla la ubicación en vivo y los avisos a los domiciliarios.</DialogDescription>
        </DialogHeader>
      <div className="space-y-3">
        {providers.map(({ key, label }) => (
          <div key={key} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <div>
              <p className="text-sm font-medium">{label}</p>
              <p className="text-sm text-muted-foreground">{states[key] ? "Habilitado" : "Pausado"}</p>
            </div>
            <Button variant="outline" disabled={saving !== null} onClick={() => void toggle(key)}>
              {saving === key ? "Guardando…" : states[key] ? "Pausar" : "Habilitar"}
            </Button>
          </div>
        ))}
      </div>
      </DialogContent>
    </Dialog>
  );
}
