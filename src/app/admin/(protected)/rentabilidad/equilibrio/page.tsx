import { BusinessStatusBadge } from "@/components/admin/business-status-badge";
import { equilibriumStatus } from "@/features/finance/business-status";
import { z } from "zod";
import { checkStaff } from "@/features/auth/guard";
import { getCogsForOrders, sumCogs } from "@/features/finance/cogs";
import { fetchExpenses } from "@/features/finance/expenses";
import { readPages } from "@/features/finance/queries";
import { recordedEquilibrium } from "@/features/finance/recorded-equilibrium";
import { formatCOP } from "@/lib/format";
import { percent } from "@/lib/restaurant-metrics";
import { bogotaToday } from "@/lib/bogota";
import { addDays } from "@/lib/sales-analytics";
import { createClient } from "@/lib/supabase/server";
import { ContextHelp } from "@/components/admin/context-help";
import { ExpenseClassification } from "@/components/admin/expense-classification";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Punto de equilibrio · Tetsu Burger" };

export default async function EquilibriumPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const staff = await checkStaff();
  if (!staff.ok) return <p>Acceso denegado.</p>;
  const { mes } = await searchParams;
  const today = bogotaToday();
  const current = today.slice(0, 7);
  const month =
    typeof mes === "string" &&
    z.iso.date().safeParse(mes + "-01").success &&
    mes <= current
      ? mes
      : current;
  const from = month + "-01";
  const to =
    month === current
      ? today
      : addDays(addDays(from, 31).slice(0, 7) + "-01", -1);
  const db = await createClient();
  const [orders, expenses, setting] = await Promise.all([
    readPages((start, end) =>
      db
        .from("orders")
        .select("id,subtotal,final_adjustment")
        .eq("status", "ENTREGADO")
        .gte("created_at", from + "T00:00:00-05:00")
        .lt("created_at", addDays(to, 1) + "T00:00:00-05:00")
        .order("id")
        .range(start, end),
    ),
    fetchExpenses(db, from, to),
    db
      .from("settings")
      .select("value,updated_at")
      .eq("key", "equilibrium:" + month)
      .eq("is_public", false)
      .maybeSingle(),
  ]);
  if (setting.error)
    throw new Error("No se pudo consultar la clasificación de gastos.");
  const initial = z
    .record(z.string(), z.enum(["fixed", "variable"]))
    .parse(setting.data?.value ?? {});
  const version = setting.data?.updated_at ?? null;
  const rows = expenses.filter((e) => !e.includedInProductCost);
  const costs = await getCogsForOrders(orders.map((order) => order.id));
  const sales = orders.reduce(
    (s, o) => s + Number(o.subtotal) - Number(o.final_adjustment ?? 0),
    0,
  );
  const cost = sumCogs(costs.map);
  const calculation = recordedEquilibrium(
    sales,
    orders.length,
    cost,
    costs.incompleteSnapshot,
    rows,
    initial,
  );
  const { fixed, variable, profit, result } = calculation;
  const metrics = [
    [
      "Ventas netas",
      formatCOP(sales),
      "Es el ingreso por productos entregados, sin domicilios.",
      "Sumamos los subtotales de " + orders.length + " pedidos entregados y restamos los ajustes del período.",
    ],
    [
      "Costo vendido",
      formatCOP(cost),
      "Es el costo de los productos y adicionales entregados.",
      "Multiplicamos las unidades por su costo y sumamos los adicionales. Las compras de inventario no se descuentan otra vez.",
    ],
    [
      "Gastos fijos",
      formatCOP(fixed),
      "Son pagos que no dependen de las unidades vendidas, como el arriendo.",
      "Sumamos los gastos del mes marcados como fijos. Los pendientes de clasificar aún no entran aquí.",
    ],
    [
      "Gastos variables",
      formatCOP(variable),
      "Son gastos que cambian con las ventas, como las comisiones por pedido.",
      "Sumamos los gastos marcados como variables y excluimos los ya incluidos en el costo vendido.",
    ],
    [
      costs.incompleteSnapshot
        ? "Resultado provisional"
        : "Resultado operativo",
      formatCOP(profit),
      "Es la ganancia o pérdida registrada del mes.",
      formatCOP(sales) + " en ventas menos " + formatCOP(cost) + " de costo vendido y " + formatCOP(sales-cost-profit) + " en gastos, incluidos los pendientes de clasificar.",
    ],
  ];
  const targets = result
    ? [
        [
          "Ventas necesarias",
          formatCOP(Math.ceil(result.target)),
          "Es el mínimo de ventas para cubrir los costos y gastos registrados, con el margen observado.",
          "Dividimos " + formatCOP(fixed) + " de gastos fijos entre el margen de contribución de " + percent(result.contribution,sales) + " y redondeamos hacia arriba.",
        ],
        [
          "Pedidos necesarios",
          String(result.orders),
          "Son los pedidos que necesitas para cubrir los gastos fijos si se mantiene el aporte promedio.",
          "Cada pedido aporta en promedio " + formatCOP(result.contribution/orders.length) + ". Dividimos " + formatCOP(fixed) + " entre ese aporte y redondeamos hacia arriba.",
        ],
        [
          "Margen de seguridad",
          percent(result.safety, sales),
          "Indica cuánto pueden bajar las ventas antes de tener pérdidas. Si es negativo, falta cubrir gastos fijos.",
          "Restamos la meta de " + formatCOP(result.target) + " a las ventas de " + formatCOP(sales) + " y dividimos la diferencia entre esas ventas.",
        ],
        [
          "Contribución",
          percent(result.contribution, sales),
          "Es la parte de cada venta que queda para cubrir gastos fijos y generar utilidad.",
          "Tras descontar el costo vendido y los gastos variables quedan " + formatCOP(result.contribution) + " de " + formatCOP(sales) + " vendidos.",
        ],
      ]
    : [];
  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 lg:p-6">
      <PageHeader
        title="Punto de equilibrio mensual"
        description={
          from +
          " – " +
          to +
          (month === current
            ? " · Mes en curso, solo registros a la fecha"
            : " · Según registros del mes")
        }
      >
        <Button asChild>
          <a href="/admin/rentabilidad">Volver a Rentabilidad</a>
        </Button>
      </PageHeader>
      <form className="flex flex-wrap items-center gap-2">
        <input
          aria-label="Mes de consulta"
          name="mes"
          type="month"
          required
          max={current}
          defaultValue={month}
          className="rounded-lg border bg-card p-2"
        />
        <Button type="submit">Consultar mes</Button>
        <BusinessStatusBadge status={equilibriumStatus(calculation, sales, orders.length, month === current)} />
      </form>
      {[targets, metrics].map(
        (group, i) =>
          group.length > 0 && (
            <div key={i} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {group.map(([label, value, tip, explanation]) => (
                <section key={label} className="rounded-2xl border bg-card p-4">
                  <div className="flex items-center justify-between text-sm text-muted-foreground">
                    {label}
                    <ContextHelp label={label} explanation={explanation}>{tip}</ContextHelp>
                  </div>
                  <strong className="text-xl tabular-nums">{value}</strong>
                </section>
              ))}
            </div>
          ),
      )}
      {rows.length > 0 && (
        <ExpenseClassification
          key={month + version}
          month={month}
          version={version}
          initial={initial}
          rows={rows}
        />
      )}
    </div>
  );
}
