import { checkStaff } from "@/features/auth/guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { coordinates } from "@/features/delivery/google-routes";
import { streetRoute } from "@/features/delivery/street-route";
import { rateLimit } from "@/lib/rate-limit";
import { z } from "zod";
const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private,no-store" },
  });
export async function GET() {
  if (!(await checkStaff()).ok) return reply({}, 403);
  const db = createAdminClient(),
    session = await createClient();
  const [drivers, assignments, locations, plan, setting] = await Promise.all([
    db
      .from("couriers")
      .select("id,name,phone,active,available,last_seen_at")
      .eq("active", true)
      .order("name"),
    db
      .from("delivery_assignments")
      .select(
        "id,order_id,courier_id,received_at,accepted_at,departed_at,handed_at,orders!inner(order_number,customer_name,customer_phone,customer_address,status,driver_handoff_at)",
      )
      .eq("status", "ASSIGNED")
      .is("handed_at", null)
      .is("orders.driver_handoff_at", null)
      .neq("mode", "EXTERNAL_MANUAL"),
    session
      .from("delivery_latest_locations")
      .select("*")
      .gt("received_at", new Date(Date.now() - 900000).toISOString()),
    db
      .from("delivery_rate_plans")
      .select("kitchen_latitude,kitchen_longitude")
      .eq("active", true)
      .maybeSingle(),
    db
      .from("settings")
      .select("value")
      .eq("key", "delivery_pickup_pin")
      .maybeSingle(),
  ]);
  if (
    drivers.error ||
    assignments.error ||
    locations.error ||
    plan.error ||
    setting.error
  )
    return reply({}, 503);
  const ids = assignments.data.map((j) => j.order_id);
  const points = new Map();
  if (ids.length) {
    const rows = await Promise.all(
      ["delivery_quotes", "delivery_pins"].map((t) =>
        db.from(t).select("order_id,latitude,longitude").in("order_id", ids),
      ),
    );
    for (const list of rows) {
      if (list.error) return reply({}, 503);
      for (const p of list.data) {
        const point = coordinates.safeParse(p);
        if (point.success) points.set(p.order_id, point.data);
      }
    }
  }
  const origin = coordinates.safeParse({
    latitude: plan.data?.kitchen_latitude,
    longitude: plan.data?.kitchen_longitude,
  });
  return reply({
    drivers: drivers.data,
    locations: locations.data,
    jobs: assignments.data.map((j) => ({
      ...j,
      destination: points.get(j.order_id),
    })),
    kitchen: origin.data ?? coordinates.safeParse(setting.data?.value).data,
    locked: origin.success,
  });
}
export async function POST(request: Request) {
  const staff = await checkStaff();
  if (!staff.ok) return reply({}, 403);
  const body = await request.json().catch(() => null);
  const db = createAdminClient();
  if (body?.pickup) {
    if (!staff.isAdmin) return reply({}, 403);
    const pin = coordinates.safeParse(body.pickup);
    if (!pin.success) return reply({}, 400);
    const { error } = await db
      .from("settings")
      .upsert({
        key: "delivery_pickup_pin",
        value: pin.data,
        is_public: false,
        updated_by: staff.userId,
      });
    return reply({}, error ? 503 : 200);
  }
  if (!z.uuid().safeParse(body?.id).success) return reply({}, 400);
  const session = await createClient();
  const { data: job } = await db
    .from("delivery_assignments")
    .select("order_id,courier_id")
    .eq("id", body.id)
    .eq("status", "ASSIGNED")
    .is("handed_at", null)
    .neq("mode", "EXTERNAL_MANUAL")
    .maybeSingle();
  if (!job) return reply({}, 404);
  const [loc, pin, quote] = await Promise.all([
    session
      .from("delivery_latest_locations")
      .select("latitude,longitude")
      .eq("courier_id", job.courier_id)
      .gt("captured_at", new Date(Date.now() - 90000).toISOString())
      .maybeSingle(),
    db
      .from("delivery_pins")
      .select("latitude,longitude")
      .eq("order_id", job.order_id)
      .maybeSingle(),
    db
      .from("delivery_quotes")
      .select("latitude,longitude")
      .eq("order_id", job.order_id)
      .maybeSingle(),
  ]);
  const a = coordinates.safeParse(loc.data),
    b = coordinates.safeParse(pin.data ?? quote.data);
  if (!a.success || !b.success) return reply({}, 409);
  if (
    !(
      await rateLimit(
        "fleet-route:" + body.id,
        { windowMs: 60000, max: 1 },
        { failClosed: true },
      )
    ).allowed
  )
    return reply({}, 429);
  try {
    return reply(await streetRoute(a.data, b.data));
  } catch {
    return reply({}, 503);
  }
}
