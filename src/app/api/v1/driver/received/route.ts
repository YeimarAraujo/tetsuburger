import { z } from "zod";
import {
  driverRoute,
  requireDriver,
  parseBody,
} from "@/features/delivery/driver-api";
export const POST = driverRoute(async (request) => {
  const { db, courier } = await requireDriver(request);
  const { ids } = await parseBody(
    request,
    z.object({ ids: z.array(z.uuid()).min(1).max(50) }),
  );
  const { error } = await db
    .from("delivery_assignments")
    .update({ received_at: new Date().toISOString() })
    .in("id", ids)
    .eq("courier_id", courier.id)
    .eq("status", "ASSIGNED")
    .is("received_at", null);
  if (error) throw error;
  return { ok: true };
});
