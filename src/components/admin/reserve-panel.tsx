"use client";
import { Wallet } from "lucide-react";
import { CashDialog } from "./cash-dialog";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatPaymentCOP as money } from "@/lib/format";
import type { Liquidity } from "@/features/finance/liquidity";
import { reservePlan } from "@/features/finance/reserves";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ContextHelp } from "./context-help";

function pesos(value: string) {
  return /^\d{1,12}([.,]\d{1,2})?$/.test(value)
    ? Number(value.replace(",", "."))
    : NaN;
}

export function ReservePanel({
  flow,
  compact = false,
}: {
  flow: Liquidity;
  compact?: boolean;
}) {
  const [count, setCount] = useState("");
  const [extra, setExtra] = useState("");
  const [confirmed, confirm] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const balance = Math.round((flow.purchases + flow.profits) * 100) / 100;
  const h = flow.history;
  const plan = reservePlan(
    flow,
    count ? pesos(count) : Math.max(0, balance),
    extra ? pesos(extra) : 0,
  );
  const blocked = flow.unavailable
    ? "No se pudieron verificar los pagos de reparto."
    : flow.unsettled
      ? flow.unsettled + " entregas sin liquidar. Liquídalas antes de retirar."
      : !h?.ready
        ? "Falta historial de compras y gastos. Se requieren cuatro semanas con pagos registrados."
        : !plan
          ? "Usa pesos sin separadores de miles."
          : "";
  const verified = confirmed && !pending && !blocked && plan;
  return (
    <CashDialog title="¿Cuánto puedo retirar hoy?" icon={Wallet} anchor={compact ? undefined : "reservas"}>
      <section className="space-y-4 bg-card p-4 sm:p-6">
        <header className="flex flex-wrap items-start justify-between gap-2 pr-10">
          <div>
            <h2 className="flex items-center gap-2 font-semibold">
              ¿Cuánto puedo retirar hoy?
              <ContextHelp
                label="Límite de retiro"
                explanation="Usamos el menor entre caja registrada y saldo comprobado. Restamos compras protegidas, gastos previstos, colchón, liquidaciones y obligaciones adicionales. No contamos ventas futuras."
              >
                Es una estimación de liquidez para siete días. No determina la
                utilidad ni mueve dinero.
              </ContextHelp>
            </h2>
            <p className="text-xs text-muted-foreground">
              {flow.today} · Caja registrada {money(balance)} · 7 días sin ventas
              nuevas
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => {
              confirm(false);
              start(() => router.refresh());
            }}
          >
            {pending ? "Actualizando…" : "Actualizar"}
          </Button>
        </header>
        <div aria-live="polite" className="flex flex-wrap items-center gap-3">
          <strong className="text-3xl tabular-nums">
            {blocked || pending ? "Por verificar" : money(plan?.limit ?? 0)}
          </strong>
          <span
            className={
              "rounded-full px-3 py-1 text-xs font-semibold " +
              (verified && plan?.limit
                ? "bg-emerald-100 text-emerald-900"
                : "bg-orange-100 text-orange-900")
            }
          >
            {blocked
              ? "Revisión pendiente"
              : !plan?.limit
                ? "Sin excedente"
                : verified
                  ? "Límite según datos confirmados"
                  : "Estimación sin confirmar"}
          </span>
        </div>
        {blocked && (
          <p role="alert" className="text-sm">
            {blocked}
          </p>
        )}
        {plan && h && (
          <>
            <div
              className={
                "grid gap-2 sm:grid-cols-2 " + (compact ? "" : "lg:grid-cols-4")
              }
            >
              {(
                [
                  [
                    "Compras protegidas",
                    plan.stock,
                    "Se conserva toda la base de compras o el promedio semanal pagado, el mayor de ambos.",
                    "Promedio de compras por semana " +
                      money(h.buy) +
                      ". Faltante de la base " +
                      money(Math.max(0, h.buy - flow.purchases)) +
                      ".",
                  ],
                  [
                    "Operación · 7 días",
                    h.run,
                    "Promedio semanal de gastos pagados durante los 28 días anteriores.",
                    "Excluye traslados, retiros, movimientos de socios y reparto.",
                  ],
                  [
                    "Reserva para imprevistos",
                    plan.cushion,
                    "Margen adicional para cubrir la semana más costosa de las cuatro anteriores.",
                    "Pico de compras y gastos " +
                      money(h.peak) +
                      ". Solo se aparta lo que excede las compras protegidas y la operación.",
                  ],
                  [
                    "Reparto pendiente",
                    flow.payable,
                    "Liquidaciones registradas aún por pagar.",
                    "Se descuentan una vez. Las entregas sin liquidar requieren revisión.",
                  ],
                ] as const
              ).map(([label, value, tip, why]) => (
                <div className="rounded-xl bg-muted/60 p-3" key={label}>
                  <div className="flex items-center justify-between gap-1 text-xs">
                    {label}
                    <ContextHelp label={label} explanation={why}>
                      {tip}
                    </ContextHelp>
                  </div>
                  <strong className="text-lg tabular-nums">{money(value)}</strong>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <strong>Objetivo de reserva {money(plan.protectedTotal)}</strong>
              <span>
                Cobertura media {plan.coverage}% · {plan.days} días
              </span>
              <ContextHelp
                label="Cobertura semanal"
                explanation="Saldo disponible tras reparto y pagos adicionales dividido por el promedio semanal de compras y gastos. El límite de retiro protege también el pico histórico y la base de compras."
              >
                Cuánto tiempo podría alcanzar la caja al ritmo promedio, sin
                nuevos ingresos.
              </ContextHelp>
            </div>
            {plan.shortage > 0 && (
              <p className="text-sm font-medium text-orange-800 dark:text-orange-300">
                Faltan {money(plan.shortage)} para cubrir el objetivo. Prioriza la
                reposición y los pagos próximos.
              </p>
            )}
          </>
        )}
        {!compact && h?.ready && !flow.unavailable && !flow.unsettled && (
          <div className="space-y-3 border-t pt-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Efectivo contado + bancos disponibles
                <Input
                  inputMode="decimal"
                  placeholder="Saldo comprobado en COP"
                  value={count}
                  onChange={(e) => {
                    setCount(e.target.value);
                    confirm(false);
                  }}
                />
              </label>
              <label>
                Pagos adicionales por cubrir
                <Input
                  inputMode="decimal"
                  placeholder="0 si ya están cubiertos"
                  value={extra}
                  onChange={(e) => {
                    setExtra(e.target.value);
                    confirm(false);
                  }}
                />
              </label>
            </div>
            <p className="text-xs text-muted-foreground">
              Incluye solo lo que exceda las reservas mostradas, como nómina,
              impuestos o proveedores. Valores de consulta, sin cambios en caja.
            </p>
            <Button
              disabled={!plan || !count || !extra || pending || confirmed}
              onClick={() =>
                start(() => {
                  router.refresh();
                  confirm(true);
                })
              }
            >
              {" "}
              {confirmed && !pending
                ? "Datos confirmados"
                : "Confirmar saldo y obligaciones"}
            </Button>
          </div>
        )}
        {compact && (
          <Button asChild>
            <a href="/admin/caja#reservas">Verificar retiro en Caja</a>
          </Button>
        )}
      </section>
    </CashDialog>
  );
}
