import { createClient } from "@/lib/supabase/server";
import {
  ManualOrderForm,
  type ManualProduct,
} from "@/components/admin/orders/manual-order-form";
import { getAddonsAvailability } from "@/lib/consumption-availability";
import { PageHeader } from "@/components/admin/page-header";

export const metadata = {
  title: "Nuevo pedido manual · TETSU BURGER Admin",
};

export const dynamic = "force-dynamic";

import { createManualOrder } from "@/features/orders/manual-actions";
import { Training } from "@/components/admin/orders/training";
import { readPages } from "@/features/finance/queries";
export default async function ManualOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ modo?: string }>;
}) {
  const practice = (await searchParams).modo === "prueba";
  const supabase = await createClient();

  const [productsRes, addonsRes, productAddonsRes, settingsRes, couriers] =
    await Promise.all([
      supabase
        .from("products")
        .select("id, name, price, image_url, is_available")
        .eq("is_active", true)
        .order("name"),
      supabase.from("addons").select("id, name, price").eq("is_active", true),
      supabase.from("product_addons").select("product_id, addon_id"),
      supabase.from("settings").select("key, value").eq("is_public", true),
      supabase
        .from("couriers")
        .select("id, name, active")
        .eq("active", true)
        .order("name"),
    ]);

  const rawProducts = productsRes.data ?? [];

  const availabilityByProduct = await getAddonsAvailability(
    rawProducts.map((p) => p.id),
  );

  const addonMap = new Map(
    (addonsRes.data ?? []).map((a) => [
      a.id,
      { id: a.id, name: a.name, price: Number(a.price) },
    ]),
  );

  const productAddonsMap = new Map<string, string[]>();
  for (const pa of productAddonsRes.data ?? []) {
    if (!addonMap.has(pa.addon_id)) continue;
    const list = productAddonsMap.get(pa.product_id) ?? [];
    list.push(pa.addon_id);
    productAddonsMap.set(pa.product_id, list);
  }

  const products: ManualProduct[] = rawProducts.map((p) => {
    const avail = availabilityByProduct.get(p.id) ?? new Map<string, boolean>();
    return {
      id: p.id,
      name: p.name,
      price: Number(p.price),
      image_url: p.image_url,
      is_available: p.is_available,
      addons: (productAddonsMap.get(p.id) ?? [])
        .map((id) => addonMap.get(id))
        .filter((a): a is NonNullable<typeof a> => Boolean(a))
        .map((a) => ({ ...a, available: avail.get(a.id) })),
    };
  });

  const settings = Object.fromEntries(
    (settingsRes.data ?? []).map((r) => [r.key, r.value]),
  ) as Record<string, unknown>;

  if (practice) {
    const [base, extras, supplies] = await Promise.all([
      readPages((a, b) =>
        supabase
          .from("product_consumptions")
          .select("product_id,inventory_item_id,quantity")
          .order("product_id")
          .order("inventory_item_id")
          .range(a, b),
      ),
      readPages((a, b) =>
        supabase
          .from("addon_consumptions")
          .select("addon_id,inventory_item_id,quantity")
          .order("addon_id")
          .order("inventory_item_id")
          .range(a, b),
      ),
      readPages((a, b) =>
        supabase
          .from("inventory_items")
          .select("id,name,unit,cost,current_stock")
          .order("id")
          .range(a, b),
      ),
    ]);
    const recipes = [
      ...base.map((r) => ({
        source: "product:" + r.product_id,
        item: r.inventory_item_id,
        quantity: Number(r.quantity),
      })),
      ...extras.map((r) => ({
        source: "addon:" + r.addon_id,
        item: r.inventory_item_id,
        quantity: Number(r.quantity),
      })),
    ];
    return (
      <Training
        products={products}
        couriers={couriers.data ?? []}
        defaultDeliveryFee={Number(settings.delivery_fee ?? 0)}
        catalog={{ supplies, recipes }}
      />
    );
  }
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 lg:p-6">
      <PageHeader
        title="Nuevo pedido manual"
        description="Registra pedidos tomados por llamada, en mesa o por WhatsApp"
      />

      <ManualOrderForm
        submitAction={createManualOrder}
        products={products}
        couriers={couriers.data ?? undefined}
        defaultDeliveryFee={Number(settings.delivery_fee ?? 0)}
      />
    </div>
  );
}
