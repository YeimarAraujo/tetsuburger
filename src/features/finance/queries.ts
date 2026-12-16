import { periodCuts } from "@/features/inventory/control";
import "server-only";
import { addDays } from "@/lib/sales-analytics";
import { kitchenPrefix, kitchenPeriodSchema, periodKey, recentKitchenPeriods, type KitchenHistory } from "./kitchen-period";
import { createClient } from "@/lib/supabase/server";
import { listCourierSettlements, listPendingDeliveryCounts } from "@/features/couriers/queries";
import { settlementTotals, pendingDeliveryCount } from "@/features/couriers/types";
import {reserveHistory} from "./reserves";
import { cashFlow, type Movement, type Liquidity } from "./liquidity";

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

export async function getLiquidity(from: string, to: string, today: string, existing?:Movement[]): Promise<Liquidity> {
  const db = await createClient();
  const [movements, settlements, counts] = await Promise.all([
    existing ?? readPages((start, end) => db.from("caja_movements")
      .select("movement_date,tipo,bolsillo,amount,ref_type")
      .lte("movement_date", today).order("id").range(start, end)),
    listCourierSettlements(),
    listPendingDeliveryCounts(),
  ]);
  return {
    ...cashFlow(movements, from, to, today),
    history:reserveHistory(movements,today),
    payable: settlements.settlements.reduce((sum, s) => sum + Math.max(0, settlementTotals(s).payable), 0),
    unsettled: Object.values(counts ?? {}).reduce((sum, days) => sum + pendingDeliveryCount(days, today), 0),
    unavailable: settlements.unavailable || !counts,
  };
}

export async function getKitchenHistory(from: string, to: string): Promise<KitchenHistory> {
  const db = await createClient();
  const key = periodKey(from, to);
  const previous = addDays(from, -1);
  const [saved, prior, recent, counts, comparison] = await Promise.all([
    db.from("settings").select("value, updated_at").eq("key", key).eq("is_public", false).maybeSingle(),
    db.from("settings").select("value").eq("is_public", false)
      .like("key", kitchenPrefix + previous + ":%").not("value->>closing", "is", null)
      .order("updated_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("settings").select("key,value").eq("is_public", false)
      .like("key", kitchenPrefix + "%")
      .order("updated_at", { ascending: false }).order("key", { ascending: false }).limit(12),
    db.from("settings").select("key,value").eq("is_public",false).in("key",[
      "stocktake:"+from+":opening","stocktake:"+previous+":closing","stocktake:"+to+":closing","stocktake:"+previous+":quick","stocktake:"+to+":quick"
    ]),
    db.rpc("kitchen_comparison",{first_day:from,last_day:to}),
  ]);
  const current = kitchenPeriodSchema.safeParse(saved.data?.value);
  const priorPeriod = kitchenPeriodSchema.safeParse(prior.data?.value);
  const unavailable = !!saved.error || (!!saved.data && (!current.success ||
    current.data.from !== from || current.data.to !== to));
  return {
    ...periodCuts(counts.data??[],from,previous,to),
    comparison:comparison.error?null:comparison.data,
    current: current.success && !unavailable ? current.data : null,
    version: saved.data?.updated_at ?? null,
    previousClosing: priorPeriod.success && priorPeriod.data.to === previous ? priorPeriod.data.closing : null,
    recent: recentKitchenPeriods(recent.data ?? []),
    historyError: !!counts.error || !!recent.error || !!prior.error,
    unavailable,
  };
}
