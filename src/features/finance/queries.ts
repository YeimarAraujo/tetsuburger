import "server-only";
import { createClient } from "@/lib/supabase/server";
import { listCourierSettlements, listPendingDeliveryCounts } from "@/features/couriers/queries";
import { settlementTotals, pendingDeliveryCount } from "@/features/couriers/types";
import { cashFlow, type Liquidity } from "./liquidity";

export async function readPages<T>(fetchPage: (start: number, end: number) =>
  PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await fetchPage(rows.length, rows.length + 499);
    if (error || !data) throw new Error("No se pudo completar la consulta financiera.");
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}

export async function getLiquidity(from: string, to: string, today: string): Promise<Liquidity> {
  const db = await createClient();
  const [movements, settlements, counts] = await Promise.all([
    readPages((start, end) => db.from("caja_movements")
      .select("movement_date,tipo,bolsillo,amount,ref_type")
      .lte("movement_date", today).order("id").range(start, end)),
    listCourierSettlements(),
    listPendingDeliveryCounts(),
  ]);
  return {
    ...cashFlow(movements, from, to, today),
    payable: settlements.settlements.reduce((sum, s) => sum + Math.max(0, settlementTotals(s).payable), 0),
    unsettled: Object.values(counts ?? {}).reduce((sum, days) => sum + pendingDeliveryCount(days, today), 0),
    unavailable: settlements.unavailable || !counts,
  };
}
