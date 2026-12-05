import { createHash, timingSafeEqual } from "node:crypto";
import { processDeliveryPushBatch } from "@/features/delivery/delivery-push";
import { DriverApiError, driverRoute } from "@/features/delivery/driver-api";

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

export const POST = driverRoute(async (request) => {
  const secret = process.env.DELIVERY_PUSH_WORKER_SECRET;
  if (!secret || !timingSafeEqual(digest(`Bearer ${secret}`), digest(request.headers.get("authorization") ?? ""))) {
    throw new DriverApiError(403, "FORBIDDEN", "Acceso restringido.");
  }
  return processDeliveryPushBatch().catch(() => {
    throw new DriverApiError(503, "PUSH_UNAVAILABLE", "El procesamiento de avisos no está disponible.");
  });
});
