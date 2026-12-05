import { z } from "zod";
import { DriverApiError, driverRoute, parseBody, requireDriver } from "@/features/delivery/driver-api";

export const PATCH = driverRoute(async (request) => {
  const { db, courier, dispatchEnabled, userId } = await requireDriver(request);
  const { available } = await parseBody(request, z.object({ available: z.boolean() }));
  if (available && !dispatchEnabled) throw new DriverApiError(409, "DELIVERY_UNAVAILABLE", "Las ofertas están pausadas.");
  const { data, error } = await db.from("couriers").update({ available }).eq("id", courier.id)
    .eq("auth_user_id", userId).eq("active", true).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new DriverApiError(403, "DRIVER_NOT_PERMITTED", "La cuenta no está habilitada para reparto.");
  return { available };
});
