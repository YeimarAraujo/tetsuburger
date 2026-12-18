import { readPages } from "@/features/finance/queries";
import { listPackProfiles } from "@/features/inventory/pack-queries";
import { InventoryReport } from "@/components/admin/inventory-report";
import { foodCategories } from "@/features/inventory/control";
import { z } from "zod";
import { templateRecord } from "@/features/inventory/meal-template";
import { StaffMeals } from "@/components/admin/staff-meals";
import { InventoryTools } from "@/components/admin/inventory-tools";
import { bogotaToday } from "@/lib/bogota";
import { createClient } from "@/lib/supabase/server";
import {
  InventoryManager,
  type ItemRow,
} from "@/components/admin/inventory-manager";
import { PageHeader } from "@/components/admin/page-header";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Inventario · TETSU BURGER Admin",
};

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const supabase = await createClient();

  const today = bogotaToday();
  const historyDate = z.iso.date().safeParse(params.fechaConteo).data;
  const history = historyDate
    ? await supabase
        .from("settings")
        .select("key,value")
        .eq("is_public", false)
        .like("key", "stocktake:" + historyDate + ":%")
        .order("value->>at", { ascending: false })
    : null;
  if (history?.error) throw Error("No se pudo consultar el historial");
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const [
    itemsRes,
    movementsRes,
    takes,
    losses,
    latestFull,
    products,
    addons,
    meals,
    profiles,
    demand,
    overrides,
    templates,
  ] = await Promise.all([
    supabase.from("inventory_items").select("*").order("name"),
    supabase
      .from("inventory_movements")
      .select(
        "id, inventory_item_id, movement_type, quantity, reference, created_at, item:inventory_items(name)",
      )
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("settings")
      .select("key,value")
      .like("key", "stocktake:%")
      .eq("is_public", false)
      .order("value->>at", { ascending: false })
      .limit(12),
    supabase
      .from("inventory_movements")
      .select(
        "id,quantity,loss_reason,loss_value,created_at,item:inventory_items(name,unit)",
      )
      .not("loss_reason", "is", null)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("settings")
      .select("key,value")
      .eq("is_public", false)
      .or("key.like.stocktake:*:closing,key.like.stocktake:*:opening")
      .order("value->>at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("products")
      .select("id,name")
      .eq("is_active", true)
      .order("name"),
    supabase
      .from("addons")
      .select("id,name")
      .eq("is_active", true)
      .order("name"),
    supabase
      .from("staff_meals")
      .select(
        "id,employee,service_day,shift,product,portions,cost,lines:snapshot->lines,custom:request->ingredients",
      )
      .order("created_at", { ascending: false })
      .limit(12),
    listPackProfiles(),

    supabase.rpc("inventory_demand"),
    readPages((a, b) =>
      supabase
        .from("product_consumptions")
        .select("inventory_item_id")
        .gt("unit_cost", 0)
        .order("id")
        .range(a, b),
    ),
    supabase
      .from("staff_meal_templates")
      .select("id,title,portions,ingredients,revision")
      .order("title"),
  ]);

  if (
    itemsRes.error ||
    movementsRes.error ||
    takes.error ||
    losses.error ||
    latestFull.error ||
    !user
  )
    throw new Error("No se pudo cargar inventario.");
  const recent = takes.data ?? [];
  const snapshots =
    latestFull.data && !recent.some((row) => row.key === latestFull.data?.key)
      ? [...recent, latestFull.data]
      : recent;
  const usage = new Map<string, number>(
    (demand.data ?? []).map((d: { item_id: string; used: number }) => [
      d.item_id,
      Number(d.used),
    ]),
  );
  const items = ((itemsRes.data ?? []) as unknown as ItemRow[]).map((i) => ({
    ...i,
    barcode: i.barcode ?? null,
    fixedRecipes: overrides.filter((x) => x.inventory_item_id === i.id).length,
    profile: profiles.get(i.id),
    used: demand.error ? undefined : (usage.get(i.id) ?? 0),
    lastCount: snapshots
      .find((s) =>
        s.value?.lines?.some(
          (l: { id: string; physical?: boolean }) =>
            l.id === i.id && l.physical !== false,
        ),
      )
      ?.key.split(":")[1],
  }));

  const movements = (
    (movementsRes.data ?? []) as unknown as {
      id: string;
      inventory_item_id: string;
      movement_type: string;
      quantity: number;
      reference: string;
      created_at: string;
      item?: { name: string } | null;
    }[]
  ).map((m) => ({
    ...m,
    item: m.item && !Array.isArray(m.item) ? m.item : null,
  }));

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 lg:p-6">
      <PageHeader
        title="Inventario"
        description="Control de insumos y stock del negocio"
      />

      <InventoryTools
        key={historyDate ?? params.vista?.toString() ?? "base"}
        historyDate={historyDate}
        history={history?.data ?? recent}
        initial={
          historyDate || params.vista === "historial"
            ? "Historial"
            : params.vista === "costos"
              ? "Food cost"
              : params.vista === "conteo"
                ? "Conteo físico"
                : "Existencias"
        }
        report={<InventoryReport today={today} params={params} />}
        meals={
          products.error || addons.error || meals.error ? (
            <p role="alert">No se pudieron cargar las comidas.</p>
          ) : (
            <StaffMeals
              templates={
                templates.error
                  ? null
                  : templateRecord.array().parse(templates.data)
              }
              day={today}
              ingredients={items
                .filter(
                  (i) =>
                    i.is_active &&
                    foodCategories.has(i.purchase_category ?? ""),
                )
                .map(({ id, name, unit, current_stock, cost }) => ({
                  id,
                  name,
                  unit,
                  current_stock,
                  cost,
                }))}
              products={products.data ?? []}
              addons={addons.data ?? []}
              history={(meals.data ?? []).map(({ lines, custom, ...meal }) => ({
                ...meal,
                custom: Array.isArray(custom),
                lines: z
                  .array(
                    z.object({
                      name: z.string(),
                      quantity: z.number(),
                      unit: z.string(),
                    }),
                  )
                  .safeParse(lines).data,
              }))}
            />
          )
        }
        items={items.filter((i) => i.is_active)}
        day={today}
        userId={user.id}
        takes={snapshots}
        losses={(losses.data ?? []).map((row) => ({
          ...row,
          item: Array.isArray(row.item) ? row.item[0] : row.item,
        }))}
      >
        <InventoryManager items={items} movements={movements} />
      </InventoryTools>
    </div>
  );
}
