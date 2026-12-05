import { createAdminClient } from "@/lib/supabase/admin";
import { DeliveryPricingSettings } from "./delivery-pricing-settings";

// Solo se renderiza desde las vistas protegidas para administradores.
export async function DeliveryPricingPanel() {
  const db = createAdminClient();
  const [plan, zones, flags] = await Promise.all([
    db.from("delivery_rate_plans").select("*").eq("active", true).maybeSingle(),
    db.from("delivery_zones").select("*").order("name"),
    db.from("settings").select("key,value").in("key", ["delivery_module_enabled", "delivery_dynamic_pricing_enabled"]),
  ]);

  if (plan.error || zones.error || flags.error) {
    return <p role="alert" className="rounded-lg border p-4">No se pudo cargar la configuración de tarifas.</p>;
  }
  const enabled = (key: string) => flags.data.some((row) => row.key === key && row.value === true);
  return <DeliveryPricingSettings plan={plan.data} zones={zones.data}
    moduleEnabled={enabled("delivery_module_enabled")} dynamicEnabled={enabled("delivery_dynamic_pricing_enabled")} />;
}
