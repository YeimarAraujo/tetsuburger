import { listPackProfiles } from "@/features/inventory/pack-queries";
import type { Receipt } from "@/features/inventory/packs";
import { createClient } from "@/lib/supabase/server";
import { ProductionManager } from "@/components/admin/production-manager";
import { PageHeader } from "@/components/admin/page-header";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Compras del día · TETSU BURGER Admin",
};

export default async function ProductionPage() {
  const supabase = await createClient();

  const [recordsRes, itemsRes, profiles] = await Promise.all([
    supabase
      .from("production_records")
      .select(
        "id, record_date, description, quantity, unit, unit_cost, total_cost, notes, purchase_snapshot, purchase_category, freight:expenses!freight_expense_id(amount), item:inventory_items(name)",
      )
      .order("record_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("inventory_items")
      .select("id, name, unit, barcode, purchase_category,cost,current_stock")
      .eq("is_active", true)
      .order("name"),
    listPackProfiles(),
  ]);

  if (recordsRes.error || itemsRes.error)
    throw new Error("No se pudieron consultar las compras.");
  const records = (
    (recordsRes.data ?? []) as unknown as {
      id: string;
      record_date: string;
      description: string;
      quantity: number;
      unit: string;
      unit_cost: number;
      total_cost: number;
      freight: { amount: number } | null;
      notes: string;
      purchase_snapshot: Receipt | null;
      purchase_category: string | null;
      item?: { name: string } | null;
    }[]
  ).map((r) => ({
    ...r,
    freight: Number(r.freight?.amount ?? 0),
    item: r.item && !Array.isArray(r.item) ? r.item : null,
  }));

  const inventoryItems = (
    (itemsRes.data ?? []) as unknown as {
      id: string;
      name: string;
      unit: string;
      cost: number;
      current_stock: number;
      barcode: string | null;
      purchase_category: string | null;
    }[]
  ).map((i) => ({
    ...i,
    barcode: i.barcode ?? null,
    profile: profiles.get(i.id),
  }));

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 lg:p-6">
      <PageHeader
        title="Compras del día"
        description="Registra la materia prima que compraste para cocinar cada día"
      />

      <ProductionManager records={records} inventoryItems={inventoryItems} />
    </div>
  );
}
