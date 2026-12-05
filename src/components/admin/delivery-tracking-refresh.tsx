"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

export function DeliveryTrackingRefresh() {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();

  useEffect(() => {
    const supabase = createClient();
    let pending: ReturnType<typeof setTimeout> | undefined;
    function refresh() {
      clearTimeout(pending);
      pending = setTimeout(() => router.refresh(), 400);
    }
    const channel = supabase.channel("delivery-tracking-orders")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, refresh)
      .subscribe((status) => { if (status === "SUBSCRIBED") refresh(); });
    return () => {
      clearTimeout(pending);
      void supabase.removeChannel(channel);
    };
  }, [router]);

  return (
    <Button size="sm" variant="outline" disabled={refreshing} onClick={() => startTransition(() => router.refresh())}>
      <RefreshCw aria-hidden className={refreshing ? "size-4 animate-spin" : "size-4"} />
      {refreshing ? "Actualizando…" : "Actualizar"}
    </Button>
  );
}
