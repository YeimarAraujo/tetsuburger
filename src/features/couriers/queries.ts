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
