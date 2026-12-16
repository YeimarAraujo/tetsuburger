"use client";

import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import type { managementInsights } from "@/features/finance/management-insights";

export function ManagementGuide({
  cards,
  period,
  statusBadge,
  filter,
  children,
}: {
  cards: ReturnType<typeof managementInsights>;
  period: string;
  statusBadge: React.ReactNode;
  filter: React.ReactNode;
  children: React.ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  const router = useRouter();
  const [pending, start] = useTransition();
  useEffect(() => {
    const node = panel.current;
    if (!node) return;
    const db = createClient();
    let visible = false;
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      if (visible && !document.hidden) start(() => router.refresh());
    }
    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(refresh, 900);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) schedule();
    });
    observer.observe(node);
    const channel = db.channel("finance-management");
    for (const table of [
      "orders",
      "expenses",
      "production_records",
      "caja_movements",
    ]) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        schedule,
      );
    }
    channel.subscribe();
    const interval = setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      visible = false;
      observer.disconnect();
      document.removeEventListener("visibilitychange", schedule);
      clearTimeout(timer);
      clearInterval(interval);
      void db.removeChannel(channel);
    };
  }, [router]);

  return (
    <section id="guia" className="scroll-mt-24 space-y-4" ref={panel}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-bold tracking-tight">Guía de gestión</h1>{statusBadge}</div>
          <p className="text-xs text-muted-foreground">
            {period} · Actualización automática
          </p>
        </div>
        <Button
          disabled={pending}
          onClick={() => {
            start(() => router.refresh());
          }}
        >
          <RefreshCw className={pending ? "size-4 animate-spin" : "size-4"} />
          Actualizar
        </Button>
      </header>
      {filter}
      <div className="grid gap-3 md:grid-cols-3" aria-live="polite">
        {cards.map((card) => (
          <article
            key={card.title}
            className="rounded-2xl border bg-card p-4 shadow-sm"
          >
            <h3 className="text-xs font-medium text-muted-foreground">
              {card.title}
            </h3>
            <p
              className={
                "my-1 text-xl font-semibold tabular-nums " +
                (card.alert ? "text-orange-800 dark:text-orange-300" : "")
              }
            >
              {card.value}
            </p>
            <p className="text-sm leading-relaxed">{card.action}</p>
          </article>
        ))}
      </div>
      {children}
    </section>
  );
}
