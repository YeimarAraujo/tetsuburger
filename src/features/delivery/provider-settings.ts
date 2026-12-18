"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkStaff } from "@/features/auth/guard";
import { createAdminClient } from "@/lib/supabase/admin";

export async function setDeliveryProvider(input: unknown) {
  const staff = await checkStaff(true);
  if (!staff.ok) return { error: "Esta opción requiere permisos de administrador." };
  const parsed = z.object({
    key: z.enum(["delivery_live_tracking_enabled", "delivery_push_enabled"]),
    enabled: z.boolean(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Revisa la opción seleccionada." };
  const { key, enabled } = parsed.data;
  if (key === "delivery_push_enabled" && enabled && !(
    process.env.DELIVERY_PUSH_WORKER_SECRET && (
      (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) ||
      (process.env.NEXT_PUBLIC_DELIVERY_VAPID_KEY && process.env.DELIVERY_VAPID_PRIVATE_KEY && process.env.DELIVERY_VAPID_SUBJECT)
    )
  )) return { error: "Configura Firebase o Web Push y el procesador de avisos antes de activar esta opción." };

  const db = createAdminClient();
  const { data, error } = await db.from("settings").update({
    value: enabled, updated_by: staff.userId, updated_at: new Date().toISOString(),
  }).eq("key", key).select("key").maybeSingle();
  if (error || !data) return { error: "No se pudo guardar la configuración de reparto." };
  revalidatePath("/admin/domiciliarios");
  return {};
}
