import { z } from "zod";
import {
  DriverApiError,
  driverRoute,
  requireDriver,
} from "@/features/delivery/driver-api";
import { rateLimit } from "@/lib/rate-limit";

import { subscription } from "@/features/delivery/web-subscription";
const deviceSchema = z
  .object({
    token: z
      .string()
      .trim()
      .min(20)
      .max(4096)
      .regex(/^[A-Za-z0-9:_-]+$/)
      .refine((t) => !t.startsWith("web:") && !t.startsWith("ios:")),
    platform: z.enum(["android","ios"]),
  }).refine(v=>v.platform!=="ios" || v.token.length<=4092)
  .transform(v=>({token:v.platform==="ios"?"ios:"+v.token:v.token}))
  .or(
    z
      .object({ platform: z.literal("web"), subscription })
      .transform((v) => ({ token: "web:" + JSON.stringify(v.subscription) })),
  );

export const POST = driverRoute(async (request) => {
  const { db, courier } = await requireDriver(request);
  const body = deviceSchema.safeParse(await request.json().catch(() => null));
  if (!body.success)
    throw new DriverApiError(
      422,
      "INVALID_DEVICE",
      "Revisa el registro del dispositivo.",
    );

  const limit = await rateLimit(
    `delivery-device:${courier.id}`,
    { windowMs: 60_000, max: 8 },
    { failClosed: true },
  );
  if (!limit.allowed)
    throw new DriverApiError(
      429,
      "RATE_LIMITED",
      "Espera un momento y vuelve a intentar.",
    );

  const { data, error } = await db
    .from("delivery_devices")
    .upsert(
      {
        token: body.data.token,
        courier_id: courier.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "token" },
    )
    .select("id")
    .single();
  if (error)
    throw new DriverApiError(
      503,
      "DEVICE_REGISTRATION_FAILED",
      "No se pudo registrar el dispositivo.",
    );
  return data;
});
