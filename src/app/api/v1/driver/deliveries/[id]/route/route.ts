import { z } from "zod";
import { DriverApiError, driverRoute, requireDriver } from "@/features/delivery/driver-api";
import { computeDeliveryRoute, coordinates } from "@/features/delivery/google-routes";
import { rateLimit } from "@/lib/rate-limit";

const orderSchema = z.object({ status: z.string(), customer_address: z.string() });

function point(latitude: unknown, longitude: unknown) {
  const parsed = coordinates.safeParse({ latitude, longitude });
  return parsed.success ? parsed.data : null;
}

function mapsLink(destination: string) {
  if (!destination.trim()) return null;
  const url = new URL("https://www.google.com/maps/dir/");
  url.searchParams.set("api", "1");
  url.searchParams.set("destination", destination.slice(0, 280));
  url.searchParams.set("dir_action", "navigate");
  url.searchParams.set("travelmode", process.env.DELIVERY_GOOGLE_TRAVEL_MODE === "TWO_WHEELER" ? "two-wheeler" : "driving");
  return url.toString();
}

export const GET = driverRoute(async (request, context: { params: Promise<{ id: string }> }) => {
  const { db, courier } = await requireDriver(request);
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) throw new DriverApiError(404, "DELIVERY_NOT_FOUND", "No encontramos el domicilio.");

  const { data: job, error } = await db.from("delivery_assignments")
    .select("order_id,version,orders!inner(status,customer_address)")
    .eq("id", id).eq("status", "ASSIGNED").eq("courier_id", courier.id).neq("mode", "EXTERNAL_MANUAL").maybeSingle();
  if (error) throw error;
  if (!job) throw new DriverApiError(404, "DELIVERY_NOT_FOUND", "No encontramos el domicilio.");
  const order = orderSchema.parse(job.orders);
  const target = order.status === "EN_CAMINO" ? "CUSTOMER" : "KITCHEN";

  const [quote, plan, location] = await Promise.all([
    db.from("delivery_quotes").select("latitude,longitude,kitchen_latitude,kitchen_longitude").eq("order_id", job.order_id).maybeSingle(),
    db.from("delivery_rate_plans").select("kitchen_latitude,kitchen_longitude").eq("active", true).maybeSingle(),
    db.from("delivery_latest_locations").select("latitude,longitude").eq("assignment_id", id)
      .eq("courier_id", courier.id).eq("assignment_version", job.version)
      .gt("received_at", new Date(Date.now() - 120_000).toISOString()).maybeSingle(),
  ]);
  const kitchen = point(quote.data?.kitchen_latitude, quote.data?.kitchen_longitude)
    ?? point(plan.data?.kitchen_latitude, plan.data?.kitchen_longitude);
  const destination = target === "CUSTOMER" ? point(quote.data?.latitude, quote.data?.longitude) : kitchen;
  const origin = point(location.data?.latitude, location.data?.longitude);
  const address = target === "CUSTOMER" ? order.customer_address : process.env.DELIVERY_KITCHEN_MAPS_ADDRESS ?? "";
  const fallback = {
    target,
    navigationUrl: mapsLink(destination ? `${destination.latitude},${destination.longitude}` : address),
    distanceMeters: null,
    durationSeconds: null,
    encodedPolyline: null,
  };
  if (!origin || !destination || !process.env.GOOGLE_MAPS_SERVER_KEY) return fallback;

  const limit = await rateLimit(`delivery-route:${courier.id}`, { windowMs: 60_000, max: 2 }, { failClosed: true });
  if (!limit.allowed) return fallback;
  const route = await computeDeliveryRoute({ origin, destination, includePolyline: true }).catch(() => null);
  if (!route) return fallback;

  const fresh = await db.from("delivery_assignments").select("id").eq("id", id)
    .eq("version", job.version).eq("status", "ASSIGNED").eq("courier_id", courier.id).maybeSingle();
  if (!fresh.data) throw new DriverApiError(409, "STALE_ASSIGNMENT", "El domicilio cambió. Actualiza la lista.");
  return { ...fallback, ...route };
});
