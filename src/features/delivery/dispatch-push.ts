import "server-only";
import { after } from "next/server";
import { processDeliveryPushBatch } from "./delivery-push";
export function wakeDispatcher() {
  if (
    !process.env.FIREBASE_PROJECT_ID &&
    !process.env.DELIVERY_VAPID_PRIVATE_KEY
  )
    return;
  after(async () => {
    try {
      await processDeliveryPushBatch();
    } catch {
      console.error("Reintento de notificaciones de reparto pendiente");
    }
  });
}
