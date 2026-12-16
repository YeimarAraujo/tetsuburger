import "server-only";
import { createClient } from "@/lib/supabase/server";
import { readPages } from "@/features/finance/queries";
import type { PackProfile } from "./packs";
export async function listPackProfiles() {
  const db = await createClient();
  const profiles = await readPages((start, end) =>
    db
      .from("inventory_pack_profiles")
      .select("inventory_item_id,revision,coverage_days,packs")
      .order("inventory_item_id")
      .range(start, end),
  );
  return new Map(
    (profiles as PackProfile[]).map((p) => [p.inventory_item_id, p]),
  );
}
