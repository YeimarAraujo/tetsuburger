"use client";

import { kitchenCheck } from "@/features/inventory/diagnostics";
import { DateRangeFilter } from "./date-range-filter";
import { useRouter } from "next/navigation";
import { ContextHelp } from "./context-help";
import { PurchaseReview } from "./purchase-review";
import {
  summarizePurchases,
  netPurchases,
  type Purchase,
} from "@/features/finance/purchases";
import { useState, useTransition } from "react";
import { formatPaymentCOP as money } from "@/lib/format";
import { operatingCosts, percent } from "@/lib/restaurant-metrics";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { saveKitchenPeriod } from "@/features/finance/kitchen-actions";
import {
  initialKitchenValues,
  kitchenPeriodSchema,
  parseKitchenNumber,
  type KitchenHistory,
} from "@/features/finance/kitchen-period";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const fields = [
  "Inventario inicial",
  "Compras netas de alimentos y bebidas",
  "Inventario final",
  "Costo laboral sin comidas de inventario",
  "Horas trabajadas por el equipo (opcional)",
];

export function KitchenCosts({
  sales,
  labor,
  rows,
  possibleDuplicates,
  categories,
  history,
  from,
  to,
}: {
  sales: number;
  labor: number;
  rows: Purchase[];
  possibleDuplicates: string[];
  categories: string[];
  history: KitchenHistory;
  from: string;
  to: string;
}) {
  const initial = initialKitchenValues(
    history,
    categories.length ? Math.round(labor * 100) / 100 : null,
  );
  const [data, setData] = useState(initial);
  const [version, setVersion] = useState(history.version);
  const [saved, setSaved] = useState(
    history.current
      ? initialKitchenValues(
          { ...history, countedOpening: null, countedClosing: null },
          categories.length ? labor : null,
        )
      : null,
  );
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [automatic, setAutomatic] = useState(
    history.current?.automatic ?? history.current?.purchases == null,
  );
  const [adjust, setAdjust] = useState(
    String(history.current?.adjustment ?? 0),
  );
  const adjustment = /^-?\d{1,10}([.,]\d{1,2})?$/.test(adjust)
    ? Number(adjust.replace(",", "."))
    : NaN;
  const purchases = summarizePurchases(rows);
  const subtotal = purchases.food;
  const [opening, manual, closing, payroll, hours] =
    data.map(parseKitchenNumber);
  const bought = automatic ? netPurchases(subtotal, adjustment) : manual;
  const dirty =
    !saved ||
    automatic !== !!history.current?.automatic ||
    (automatic &&
      (adjustment !== (history.current?.adjustment ?? 0) ||
        bought !== history.current?.purchases)) ||
    data.some((value, i) => value !== saved[i]);
  const parsed = kitchenPeriodSchema.safeParse({
    from,
    to,
    opening,
    purchases: bought,
    automatic,
    adjustment: automatic ? adjustment : 0,
    closing,
    labor: payroll,
    hours,
  });
  const hasPayroll = payroll !== null && Number.isFinite(payroll);
  const calculated =
    opening !== null && bought !== null && closing !== null
      ? operatingCosts(
          sales,
          opening,
          bought,
          closing,
          hasPayroll ? payroll : 0,
        )
      : null;
  const food =
    history.unvalued || (automatic && purchases.count)
      ? undefined
      : calculated?.consumption;
  const comparison = history.comparison;
  const theory = comparison && !comparison.missing ? comparison.theory : null;
  const router = useRouter();
  const check = kitchenCheck(
    food,
    comparison,
    automatic ? purchases.count : 0,
    !!history.partial ||
      history.countedOpening == null ||
      history.countedClosing == null ||
      !automatic ||
      !!history.historyError,
  );
  const variance = check.gap;
  const costs = hasPayroll && food !== undefined ? calculated : null;

  function save() {
    if (!parsed.success) {
      if (automatic && (!Number.isFinite(adjustment) || (bought ?? 0) < 0)) {
        setError(
          "Revisa el ajuste. Las compras netas deben ser positivas o cero.",
        );
        return;
      }
      setError(
        data.map(parseKitchenNumber).some(Number.isNaN)
          ? "Ingresa valores positivos o cero, con hasta dos decimales y sin separadores de miles."
          : parsed.error.issues[0].message,
      );
      return;
    }
    const value = parsed.data;
    setError("");
    startTransition(async () => {
      try {
        const response = await saveKitchenPeriod(value, version);
        if (response.version) {
          setSaved(data);
          setVersion(response.version);
        } else setError(response.error ?? "No se pudo guardar.");
      } catch {
        setError(
          "No se pudo confirmar el guardado. Revisa tu conexión y vuelve a intentarlo.",
        );
      }
    });
  }

  return (
    <Card id="cocina" className="scroll-mt-20">
      <CardHeader>
        <DateRangeFilter
          from={from}
          to={to}
          pending={pending}
          onChange={(a, b) =>
            startTransition(() =>
              router.push(
                "/admin/inventario?vista=costos&from=" +
                  a +
                  "&to=" +
                  b +
                  "#control-inventario",
              ),
            )
          }
        />
        <CardTitle className="flex flex-wrap items-center gap-2">
          Consumo de cocina y personal
          <span className="rounded-full bg-muted px-3 py-1 text-xs">
            {history.unvalued
              ? "Falta valoración"
              : history.partial
                ? "Parcialmente verificado"
                : history.countedOpening != null &&
                    history.countedClosing != null
                  ? "Conteos verificados"
                  : opening != null && closing != null
                    ? "Registro manual"
                    : "Conteos pendientes"}
          </span>
        </CardTitle>
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 text-sm"
        >
          <span
            className={
              "rounded-full px-3 py-1 font-semibold " +
              (check.ok
                ? "bg-emerald-100 text-emerald-900"
                : "bg-orange-100 text-orange-900")
            }
          >
            {check.label}
          </span>
          {check.action}
        </div>
        {comparison && check.waste != null && check.waste >= 0 && (
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {[
              ["Equipo", comparison.staff],
              ["Cortesías", comparison.courtesy],
              ["Mermas", check.waste],
              ["Consumo comercial estimado", check.commercial],
            ].map(([name, value]) => (
              <div className="rounded-xl bg-muted/60 p-3 text-xs" key={name}>
                <div className="flex items-center gap-1">
                  {name}
                  {name === "Consumo comercial estimado" && (
                    <ContextHelp
                      label="Consumo comercial"
                      explanation="Al consumo total le restamos equipo, cortesías y mermas registradas. La diferencia con la receta puede incluir salidas sin explicar."
                    >
                      Alimentos y bebidas atribuibles a ventas por diferencia de
                      inventario.
                    </ContextHelp>
                  )}
                </div>
                <strong className="mt-1 block text-base">
                  {typeof value === "number" ? money(value) : "Pendiente"}
                </strong>
              </div>
            ))}
          </div>
        )}
        {history.automaticOpening && (
          <small>Apertura automática del cierre anterior.</small>
        )}
        {history.partial && (
          <small>
            Parte del inventario conserva cantidades teóricas. Los costos del
            período son estimados.
          </small>
        )}
        <p className="text-sm text-muted-foreground">
          {from} al {to} · Guarda los datos de este período en Supabase. Los
          importes se expresan en COP sin separadores de miles. No se generan
          movimientos de caja.
        </p>
        {history.historyError && (
          <p role="alert">
            No se pudo consultar todo el historial. Revisa el inventario
            inicial.
          </p>
        )}
        {history.recent.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">
              Historial · Últimos 12 períodos guardados
            </summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {history.recent.map((range) => {
                const active = range.from === from && range.to === to;
                const label =
                  range.from +
                  " al " +
                  range.to +
                  (range.draft ? " · Borrador" : "");
                return active ? (
                  <span
                    key={range.from + range.to}
                    aria-current="page"
                    className="rounded-md bg-muted p-2 text-xs font-semibold"
                  >
                    {label} · Actual
                  </span>
                ) : (
                  <a
                    className="rounded-md border p-2 text-xs hover:bg-muted"
                    key={range.from + range.to}
                    href={`/admin/inventario?vista=costos&from=${range.from}&to=${range.to}#cocina`}
                  >
                    {label}
                  </a>
                );
              })}
            </div>
          </details>
        )}
      </CardHeader>
      <CardContent className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-3">
          <p>
            Valora ambos conteos al costo. Incluye alimentos y bebidas, excluye
            empaques. Ajusta las compras por devoluciones y traslados.
          </p>
          {automatic && purchases.count > 0 && (
            <p role="alert">
              Clasifica las compras pendientes para calcular Food Cost y Prime
              Cost.
            </p>
          )}
          <PurchaseReview
            rows={rows}
            sales={sales}
            possibleDuplicates={possibleDuplicates}
          />
          {history.current?.purchases != null && !history.current.automatic && (
            <label className="flex gap-2 text-sm">
              <input
                type="checkbox"
                checked={automatic}
                disabled={pending}
                onChange={(e) => setAutomatic(e.target.checked)}
              />
              Usar Producción en lugar del valor histórico de{" "}
              {money(history.current.purchases)}. Confirma con Guardar período.
            </label>
          )}
          {automatic && (
            <label className="grid gap-1 text-sm">
              Ajuste neto de alimentos (COP) · negativo para devoluciones,
              positivo para entradas adicionales
              <Input
                inputMode="text"
                value={adjust}
                disabled={pending}
                onChange={(e) => {
                  setAdjust(e.target.value);
                  setError("");
                }}
              />
              <span className="text-xs">
                Base automática · {money(subtotal)}. No repitas los ajustes ya
                registrados en Producción.
              </span>
            </label>
          )}
          {!saved &&
            history.countedOpening == null &&
            history.previousClosing !== null &&
            !history.unavailable && (
              <p className="text-xs">
                Se sugirió el último cierre del día anterior como apertura.
                Confirma el conteo antes de guardar.
              </p>
            )}
          <a
            className="inline-flex rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
            href="/admin/inventario?vista=conteo#control-inventario"
          >
            Inventario · Conteo físico
          </a>
          {(history.countedOpening != null ||
            history.countedClosing != null) && (
            <p className="text-xs">
              Conteo confirmado de Inventario ·{" "}
              {history.countedOpening != null ? "inicial " : ""}
              {history.countedClosing != null ? "final" : ""}
            </p>
          )}
          {fields.map((label, i) => (
            <label key={label} className="grid gap-1 text-sm font-medium">
              {label}
              <Input
                disabled={pending || history.unavailable}
                inputMode="decimal"
                placeholder={i === 4 ? "Horas" : "COP"}
                readOnly={
                  i === 1 ||
                  (i === 0 && history.countedOpening != null) ||
                  (i === 2 && history.countedClosing != null)
                }
                value={
                  i === 1 && automatic
                    ? Number.isFinite(bought)
                      ? String(bought)
                      : ""
                    : data[i]
                }
                onChange={(event) => {
                  setError("");
                  setData(
                    data.map((value, j) =>
                      i === j ? event.target.value : value,
                    ),
                  );
                }}
              />
              {i === 3 && (
                <span className="text-xs font-normal text-muted-foreground">
                  {categories.length
                    ? "Detectado por categoría · " +
                      categories.join(", ") +
                      " · " +
                      money(labor)
                    : "Sin categoría laboral reconocida."}{" "}
                  Revisa salarios, prestaciones, aportes y horas extras del
                  período.
                </span>
              )}
            </label>
          ))}
          <Button
            type="button"
            disabled={
              pending || !dirty || history.unavailable || history.unvalued
            }
            onClick={save}
          >
            {pending ? "Guardando…" : "Guardar período"}
          </Button>
          <p role="status" className="text-xs text-muted-foreground">
            {history.unavailable
              ? "No se pudo leer el período. Recarga antes de editar."
              : error ||
                (!dirty
                  ? "Datos guardados en Supabase."
                  : "Guarda los cambios antes de cambiar de período. Puedes completar campos pendientes después.")}
          </p>
        </div>
        <div className="space-y-3">
          <p className="font-medium">
            Ventas netas de productos · {money(sales)}
          </p>
          <div className="rounded-xl border p-3 text-sm">
            <div className="flex items-center justify-between">
              <strong>Consumo frente a receta</strong>
              <ContextHelp
                label="Diferencia de consumo"
                explanation="Del consumo físico descontamos comidas del equipo, cortesías y mermas. Al resultado le restamos las recetas de los pedidos entregados. Revisa también recetas incompletas, cambios de costo y pedidos preparados en otra fecha."
              >
                Compara lo usado en cocina con el consumo esperado de los
                pedidos. La diferencia no demuestra una pérdida.
              </ContextHelp>
            </div>
            <p>
              Teórico ·{" "}
              {theory == null
                ? "Pendiente"
                : money(theory) + " · " + percent(theory, sales)}
            </p>
            {comparison?.estimate && (
              <small>
                Estimado con costos o categorías actuales para registros
                históricos.
              </small>
            )}
            {!!comparison?.missing && (
              <p>{comparison.missing} pedidos sin registro de consumo.</p>
            )}
            {comparison && (
              <p>
                Salidas justificadas de alimentos · {money(comparison.loss)}
              </p>
            )}
            <span
              className={
                "mt-2 inline-block rounded-full px-2 py-1 text-xs font-semibold " +
                (variance === 0 ? "bg-emerald-500/15" : "bg-orange-500/15")
              }
            >
              {variance === null
                ? "Faltan datos"
                : variance === 0
                  ? check.ok
                    ? "Coincide con receta"
                    : "Diferencia estimada $0"
                  : (variance > 0
                      ? "Sobre el teórico · "
                      : "Bajo el teórico · ") + money(Math.abs(variance))}
            </span>
          </div>
          {[
            [
              history.partial
                ? "Food cost estimado"
                : "Food cost · Consumo total",
              food,
              "Inicial + compras netas − final. Incluye mermas y consumos internos. Contrasta porciones reales con la ficha de receta.",
            ],
            [
              "Costo laboral",
              payroll,
              "Cruza las horas pagadas con la demanda por franja. Revisa demoras antes de reducir turnos.",
            ],
            [
              history.partial
                ? "Prime cost estimado"
                : "Prime cost · Consumo y personal",
              costs?.prime,
              "Suma consumo total de alimentos y costo laboral. Las comidas ya están incluidas en el consumo, una sola vez. Compáralo con períodos de duración y actividad similares.",
            ],
          ].map(([label, value, tip]) => (
            <div className="rounded-lg bg-muted/50 p-3" key={label}>
              <div className="flex items-center justify-between text-sm font-medium">
                {label}
                <ContextHelp label={"Información de " + label}>
                  {String(tip)}
                </ContextHelp>
              </div>
              <p className="text-lg font-bold tabular-nums">
                {typeof value === "number" && Number.isFinite(value)
                  ? money(value) + " · " + percent(value, sales)
                  : "Pendiente"}
              </p>
            </div>
          ))}
          {hours !== null && hours > 0 && (
            <p>Ventas por hora de trabajo · {money(sales / hours)}</p>
          )}
          <p role="status" className="text-sm font-medium">
            {sales <= 0
              ? "Se necesitan ventas positivas para calcular los porcentajes."
              : closing !== null &&
                  opening !== null &&
                  bought !== null &&
                  closing > opening + bought
                ? "El inventario final supera lo disponible. Revisa fechas, unidades y entradas."
                : automatic && purchases.count
                  ? "Hay compras pendientes de clasificación."
                  : !costs
                    ? "Completa los cuatro importes. Usa cero solo si corresponde."
                    : costs.remaining < 0
                      ? "Consumo y personal superan las ventas en " +
                        money(-costs.remaining) +
                        ". Revisa los conteos y el costo de cada turno."
                      : "Quedan " +
                        money(costs.remaining) +
                        " para empaques, alquiler y demás costos. Evita descontar de nuevo la nómina en el estado de resultados."}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
