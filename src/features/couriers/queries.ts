import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { CourierSettlement } from "./types";

export async function listCourierSettlements() {
  const supabase = await createClient();
  const settlements: CourierSettlement[] = [];
  const pageSize = 250;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from("courier_settlements").select(
      "id, closing_date, courier_name, courier_deliveries(order_id, order_number, delivered_at, rate, cash, fee_paid), courier_transactions(id, kind, amount, method, transaction_date)"
    ).order("closing_date", { ascending: false }).order("id")
      .order("delivered_at", { referencedTable: "courier_deliveries" })
      .order("created_at", { referencedTable: "courier_transactions" })
      .range(offset, offset + pageSize - 1);
    if (error) {
      console.error("No se pudieron consultar las liquidaciones de domiciliarios", {
        code: error.code,
        message: error.message,
      });
      return { settlements: [], unavailable: true };
    }
    settlements.push(...(data as CourierSettlement[]));
    if (data.length < pageSize) return { settlements, unavailable: false };
  }
}

export async function listPendingDeliveryCounts() {
  const supabase = await createClient();
  const counts: Record<string, Record<string, number>> = {};
  const dayInBogota = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" });
  let lastId: string | undefined;
  while (true) {
    let query = supabase.from("orders").select("id,courier_id,delivered_at,courier_deliveries()")
      .eq("status", "ENTREGADO").not("courier_id", "is", null)
      .not("delivered_at", "is", null).is("courier_deliveries", null).order("id").limit(500);
    if (lastId) query = query.gt("id", lastId);
    const { data, error } = await query;
    if (error) {
      console.error("No se pudieron contar las entregas pendientes", { code: error.code });
      return null;
    }
    if (!data.length) return counts;
    for (const order of data) {
      const day = dayInBogota.format(new Date(order.delivered_at));
      const days = counts[order.courier_id] ??= {};
      days[day] = (days[day] ?? 0) + 1;
    }
    lastId = data[data.length - 1].id;
  }
}
