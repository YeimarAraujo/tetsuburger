import {
  driverRoute,
  requireDriver,
  listDriverDeliveries,
} from "@/features/delivery/driver-api";
export const POST = driverRoute(async (request) => {
  const ctx = await requireDriver(request);
  const { db, courier, dispatchEnabled } = ctx;
  const [assigned, offers, presence, flags] = await Promise.all([
    listDriverDeliveries(request, "ASSIGNED", ctx),
    listDriverDeliveries(request, "OFFERED", ctx),
    db
      .from("couriers")
      .update({ last_seen_at: new Date().toISOString() })
      .eq("id", courier.id)
      .eq("auth_user_id", ctx.userId),
    db
      .from("settings")
      .select("key")
      .in("key", ["delivery_module_enabled", "delivery_live_tracking_enabled"])
      .eq("value", "true"),
  ]);
  if (presence.error) throw presence.error;
  return {
    driver: {
      ...courier,
      dispatch_enabled: dispatchEnabled,
      tracking: flags.data?.length === 2,
    },
    assigned,
    offers: assigned.length ? [] : offers,
  };
});
