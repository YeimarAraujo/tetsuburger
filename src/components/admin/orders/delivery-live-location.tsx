"use client";

import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Location = {
  latitude: number;
  longitude: number;
  accuracy: number;
  received_at: string;
};

export function DeliveryLiveLocation({ assignmentId }: { assignmentId: string }) {
  const [location, setLocation] = useState<Location | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const supabase = createClient();
    const controller = new AbortController();
    let fetchVersion = 0;
    async function refresh() {
      const version = ++fetchVersion;
      try {
        const response = await fetch(`/api/v1/admin/delivery/jobs/${assignmentId}/location`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error();
        const body: { data: Location | null } = await response.json();
        if (controller.signal.aborted || version !== fetchVersion) return;
        setLocation(body.data);
        setFailed(false);
        setLoading(false);
      } catch {
        if (controller.signal.aborted || version !== fetchVersion) return;
        setFailed(true);
        setLocation(null);
        setLoading(false);
      }
    }

    const channel = supabase.channel(`delivery-location:${assignmentId}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "delivery_latest_locations", filter: `assignment_id=eq.${assignmentId}`,
      }, () => { void refresh(); })
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "delivery_latest_locations", filter: `assignment_id=eq.${assignmentId}`,
      }, () => { void refresh(); })
      .subscribe((status) => { if (status === "SUBSCRIBED") void refresh(); });
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 20_000);
    return () => {
      controller.abort();
      clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [assignmentId]);

  const maps = location
    ? `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: `${location.latitude},${location.longitude}` })}`
    : null;
  const time = location && new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).format(new Date(location.received_at));

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2.5 text-sm">
      <div className="flex items-center gap-2" aria-live="polite">
        <MapPin aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <div>
          <p className="font-medium">{location ? "Ubicación reciente" : loading ? "Consultando ubicación…" : failed ? "GPS no disponible" : "Sin señal reciente"}</p>
          {location && <p className="text-xs text-muted-foreground">{time} · Precisión de ±{Math.round(location.accuracy)} m</p>}
        </div>
      </div>
      {maps && <a className="shrink-0 font-medium underline underline-offset-4" href={maps} target="_blank" rel="noreferrer">Abrir en Maps</a>}
    </div>
  );
}
