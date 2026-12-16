import { createClient } from "@/lib/supabase/server";
import { addDays } from "@/lib/sales-analytics";
import { getKitchenHistory, readPages } from "@/features/finance/queries";
import { fetchExpenses } from "@/features/finance/expenses";
import { purchaseFields } from "@/features/finance/purchases";
import { laborExpenses } from "@/lib/restaurant-metrics";
import { formatPaymentCOP as money } from "@/lib/format";
import { KitchenCosts } from "./kitchen-costs";
import { z } from "zod";

export async function InventoryReport({
  params,
  today,
}: {
  params: Record<string, string | string[] | undefined>;
  today: string;
}) {
  const range = z
    .object({ from: z.iso.date(), to: z.iso.date() })
    .safeParse(params);
  const { from, to } =
    range.success && range.data.from <= range.data.to && range.data.to <= today
      ? range.data
      : { from: addDays(today, -6), to: today };
  const db = await createClient();
  const [orders, expenses, rows, history] = await Promise.all([
    readPages((a, b) =>
      db
        .from("orders")
        .select("subtotal,final_adjustment")
        .eq("status", "ENTREGADO")
        .gte("created_at", from + "T00:00:00-05:00")
        .lt("created_at", addDays(to, 1) + "T00:00:00-05:00")
        .order("id")
        .range(a, b),
    ),
    fetchExpenses(db, from, to),
    readPages((a, b) =>
      db
        .from("production_records")
        .select(purchaseFields)
        .gte("record_date", from)
        .lte("record_date", to)
        .order("id")
        .range(a, b),
    ),
    getKitchenHistory(from, to),
  ]);
  const sales = orders.reduce(
    (s, o) => s + Number(o.subtotal) - Number(o.final_adjustment ?? 0),
    0,
  );
  const payroll = laborExpenses(expenses);
  const keys = new Set(
    expenses.map((e) => e.expense_date + "/" + Number(e.amount)),
  );
  const duplicates = [
    ...new Set(
      rows
        .filter((p) => keys.has(p.record_date + "/" + Number(p.total_cost)))
        .map(
          (p) =>
            p.record_date + " · " + p.description + " · " + money(p.total_cost),
        ),
    ),
  ];
  return (
    <KitchenCosts
      key={[
        from,
        to,
        history.countedOpening,
        history.countedClosing,
        history.partial,
        history.version,
      ].join("-")}
      from={from}
      to={to}
      history={history}
      sales={sales}
      rows={rows}
      possibleDuplicates={duplicates}
      labor={payroll.amount}
      categories={payroll.categories}
    />
  );
}
