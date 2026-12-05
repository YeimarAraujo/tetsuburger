import { z } from "zod";
import { checkStaff } from "@/features/auth/guard";
import { DriverApiError, driverRoute } from "@/features/delivery/driver-api";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = driverRoute(async (_request, context: { params: Promise<{ id: string }> }) => {
  const staff = await checkStaff();
  if (!staff.ok) throw new DriverApiError(403, "FORBIDDEN", "Esta consulta requiere acceso de operación.");
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) throw new DriverApiError(404, "DELIVERY_NOT_FOUND", "No encontramos el domicilio.");

  const db = createAdminClient();
  const flags = await db.from("settings").select("key").in("key", ["delivery_module_enabled", "delivery_live_tracking_enabled"]).eq("value", "true");
  if (flags.error) throw new DriverApiError(503, "LOCATION_FAILED", "No se pudo consultar el seguimiento.");
  if (flags.data.length !== 2) return null;
  const { data, error } = await db.from("delivery_latest_locations")
    .select("latitude,longitude,accuracy,captured_at,received_at")
    .eq("assignment_id", id)
    .gte("received_at", new Date(Date.now() - 120_000).toISOString())
    .maybeSingle();
  if (error) throw new DriverApiError(503, "LOCATION_FAILED", "No se pudo consultar la ubicación.");
  return data;
});
