import { z } from "zod";
import { DriverApiError, driverRoute, requireDriver } from "@/features/delivery/driver-api";
import { coordinates } from "@/features/delivery/google-routes";
import { rateLimit } from "@/lib/rate-limit";

const locationSchema = coordinates.extend({
  version: z.number().int().nonnegative(),
  accuracy: z.number().min(0).max(200),
  capturedAt: z.iso.datetime({ offset: true }),
  heading: z.number().min(0).lt(360).optional(),
  speed: z.number().min(0).max(100).optional(),
});

export const POST = driverRoute(async (request, context: { params: Promise<{ id: string }> }) => {
  const { db, courier } = await requireDriver(request);
  const { id } = await context.params;
  if (id!=="shift"&&!z.uuid().safeParse(id).success) throw new DriverApiError(404, "DELIVERY_NOT_FOUND", "No encontramos el domicilio.");
  const body = locationSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) throw new DriverApiError(422, "INVALID_LOCATION", "La ubicación recibida no es válida.");

  const limit = await rateLimit(`delivery-gps:${courier.id}`, { windowMs: 60_000, max: 90 }, { failClosed: true });
  if (!limit.allowed) throw new DriverApiError(429, "RATE_LIMITED", "Espera unos segundos para enviar la ubicación.");

  const { data, error } = await db.rpc("record_delivery_location", {
    p_id: id==="shift"?null:id,
    p_courier_id: courier.id,
    p_version: id==="shift"?null:body.data.version,
    p_latitude: body.data.latitude,
    p_longitude: body.data.longitude,
    p_accuracy: body.data.accuracy,
    p_captured_at: body.data.capturedAt,
    p_heading: body.data.heading ?? null,
    p_speed: body.data.speed ?? null,
  });
  if (error) throw new DriverApiError(503, "LOCATION_FAILED", "No se pudo guardar tu ubicación.");
  if (data === "TRACKING_DISABLED") throw new DriverApiError(403, data, "El seguimiento está desactivado.");
  if (data === "STALE_ASSIGNMENT") throw new DriverApiError(409, data, "Actualiza el domicilio antes de enviar la ubicación.");
  if (data === "STALE_LOCATION") throw new DriverApiError(422, data, "La ubicación recibida ya venció.");
  return { recorded: data === "RECORDED" };
});
export const DELETE=driverRoute(async request=>{
const {db,courier}=await requireDriver(request);
const {error}=await db.from("delivery_latest_locations").delete().eq("courier_id",courier.id);
if(error)throw error;
return {stopped:true}
});
