import { purchaseFields } from "@/features/finance/purchases";
import { RestaurantGuide } from "@/components/admin/restaurant-guide";
import { createClient } from "@/lib/supabase/server";
import { getCogsForOrders, sumCogs } from "@/features/finance/cogs";
import { fetchExpenses } from "@/features/finance/expenses";
import { FinanzasManager } from "@/components/admin/finanzas-manager";
import { PageHeader } from "@/components/admin/page-header";

import { bogotaToday } from "@/lib/bogota";
import { addDays } from "@/lib/sales-analytics";
import { getKitchenHistory, getLiquidity, readPages } from "@/features/finance/queries";
import { z } from "zod";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Finanzas · TETSU BURGER Admin",
};

export default async function FinanzasPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const today = bogotaToday();
  const range = z.object({ from: z.iso.date(), to: z.iso.date() }).safeParse(params);
  const { from, to } = range.success && range.data.from <= range.data.to && range.data.to <= today
    ? range.data : { from: addDays(today, -29), to: today };

  const supabase = await createClient();

  const [orders, expenses, production, closings, liquidity, kitchenHistory] = await Promise.all([
    readPages((start, end) => supabase
      .from("orders")
      .select("id, status, total, subtotal, final_adjustment, delivery_fee, delivery_fee_retained, payment_method, transfer_amount, origin, created_at")
      .gte("created_at", `${from}T00:00:00-05:00`)
      .lt("created_at", `${addDays(to, 1)}T00:00:00-05:00`).order("id").range(start, end)),
    fetchExpenses(supabase, from, to),
    readPages((start, end) => supabase
      .from("production_records")
      .select(purchaseFields)
      .gte("record_date", from)
      .lte("record_date", to).order("id").range(start, end)),
    readPages((start, end) => supabase
      .from("daily_closings")
      .select("id, closing_date, orders_count, sales_total, expenses_total, estimated_profit, details")
      .gte("closing_date", from)
      .lte("closing_date", to)
      .order("closing_date", { ascending: false }).order("id").range(start, end)),
    getLiquidity(from, to, today),
    getKitchenHistory(from, to),
  ]);

  // Costo de lo vendido de los pedidos entregados en el período (misma
  // fórmula que cierre/dashboard): costo guardado en cada venta.
  const deliveredIds = orders.filter((o) => o.status === "ENTREGADO").map((o) => o.id);
  const { map: cogsByOrder, missingCostCount } = await getCogsForOrders(deliveredIds);
  const cogsTotal = sumCogs(cogsByOrder);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 lg:p-6">
      <PageHeader
        title="Finanzas"
        description="Resumen financiero del período · ventas entregadas, costo de lo vendido, gastos y utilidad"
      />

      <a href="#guia" className="inline-block text-sm font-medium underline underline-offset-4">
        Consultar guía de costos, menú, personal y crecimiento
      </a>
      <FinanzasManager
        kitchenHistory={kitchenHistory}
        liquidity={liquidity}
        orders={orders}
        expenses={expenses}
        production={production}
        closings={closings.map(c => ({ ...c, details: c.details as Record<string, unknown> | null }))}
        cogsTotal={cogsTotal}
        missingCostCount={missingCostCount}
        filters={{ from, to }}
      />
      <RestaurantGuide />
    </div>
  );
}
