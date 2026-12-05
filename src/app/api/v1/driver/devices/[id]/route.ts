import { z } from "zod";
import { DriverApiError, driverRoute, requireDriver } from "@/features/delivery/driver-api";

export const DELETE = driverRoute(async (request, context: { params: Promise<{ id: string }> }) => {
  const { db, courier } = await requireDriver(request);
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) throw new DriverApiError(404, "DEVICE_NOT_FOUND", "No encontramos el dispositivo.");
  const { error } = await db.from("delivery_devices").delete().eq("id", id).eq("courier_id", courier.id);
  if (error) throw new DriverApiError(503, "DEVICE_REMOVAL_FAILED", "No se pudo desvincular el dispositivo.");
  return { removed: true };
});
