import "server-only";
import { createSign } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";

const pushText = {
  OFFERED: "Hay un domicilio disponible.",
  ASSIGNED: "Te asignaron un domicilio.",
  READY: "El pedido está listo para recoger.",
  REASSIGNED: "El domicilio fue reasignado.",
  CANCELLED: "El domicilio fue cancelado.",
} as const;

const batchSchema = z.array(z.object({
  id: z.uuid(),
  assignment_id: z.uuid(),
  device_id: z.uuid(),
  courier_id: z.uuid(),
  kind: z.enum(["OFFERED", "ASSIGNED", "READY", "REASSIGNED", "CANCELLED"]),
  assignment_version: z.number().int(),
  attempts: z.number().int().positive(),
  created_at: z.iso.datetime({ offset: true }),
}));

type BatchEntry = z.infer<typeof batchSchema>[number];
type Sender = { project: string; bearer: string };
type Database = ReturnType<typeof createAdminClient>;

let credential: { token: Sender; expiration: number } | null = null;
const oauthUrl = "https://oauth2.googleapis.com/token";

async function authorizedSender(): Promise<Sender | null> {
  const project = process.env.FIREBASE_PROJECT_ID?.trim();
  const email = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const key = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!project || !/^[a-z0-9-]+$/.test(project) || !email || !key) return null;
  if (credential && credential.expiration > Date.now() + 60_000) return credential.token;

  const issued = Math.floor(Date.now() / 1000);
  const claims = {
    iss: email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: oauthUrl,
    iat: issued,
    exp: issued + 3600,
  };
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const unsigned = `${header}.${payload}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(key, "base64url");
  const response = await fetch(oauthUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
    signal: AbortSignal.timeout(4000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("FCM_OAUTH_UNAVAILABLE");
  const token = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() }).parse(await response.json());
  credential = {
    token: { project, bearer: token.access_token },
    expiration: Date.now() + token.expires_in * 1000,
  };
  return credential.token;
}

async function sendPush(sender: Sender, token: string, event: BatchEntry) {
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${sender.project}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${sender.bearer}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: "Tetsu Delivery", body: pushText[event.kind] },
        data: { event_id: event.id, delivery_id: event.assignment_id, event: event.kind },
        android: {
          ttl: "300s",
          notification: { channel_id: "delivery_updates", tag: event.id, visibility: "PRIVATE" },
        },
      },
    }),
    signal: AbortSignal.timeout(3500),
    cache: "no-store",
  }).catch(() => null);
  if (!response || response.status === 429 || response.status >= 500) return "retry";
  if (response.ok) return "sent";
  if (response.status === 401 || response.status === 403) {
    credential = null;
    return "retry";
  }
  const failure = await response.json().catch(() => null);
  const invalid = z.object({
    error: z.object({ details: z.array(z.object({ errorCode: z.string().optional() })) }),
  }).safeParse(failure);
  if (invalid.success && invalid.data.error.details.some((item) => item.errorCode === "UNREGISTERED")) {
    return "invalid_device";
  }
  return "rejected";
}

async function processEntry(db: Database, sender: Sender, event: BatchEntry) {
  const [device, job, courier] = await Promise.all([
    db.from("delivery_devices").select("token, updated_at").eq("id", event.device_id).eq("courier_id", event.courier_id).maybeSingle(),
    db.from("delivery_assignments").select("status,version,courier_id").eq("id", event.assignment_id).maybeSingle(),
    db.from("couriers").select("id,available").eq("id", event.courier_id).eq("active", true).not("auth_user_id", "is", null).maybeSingle(),
  ]);
  if (device.error || job.error || courier.error) return "retry";
  if (!device.data || !job.data || !courier.data || Date.now() - Date.parse(event.created_at) > 300_000) return "expired";

  if (event.kind === "OFFERED") {
    if (!courier.data.available || job.data.status !== "OFFERED" || job.data.version !== event.assignment_version) return "expired";
  } else if (event.kind === "ASSIGNED" || event.kind === "READY") {
    if (job.data.status !== "ASSIGNED" || job.data.courier_id !== event.courier_id || job.data.version !== event.assignment_version) return "expired";
  }

  const result = await sendPush(sender, device.data.token, event);
  if (result === "invalid_device") {
    const { error } = await db.from("delivery_devices").delete()
      .eq("id", event.device_id).eq("courier_id", event.courier_id).eq("updated_at", device.data.updated_at);
    if (error) return "retry";
  }
  return result;
}

export async function processDeliveryPushBatch() {
  const db = createAdminClient();
  const flags = await db.from("settings").select("key")
    .in("key", ["delivery_module_enabled", "delivery_push_enabled"]).eq("value", "true");
  if (flags.error) throw new Error("PUSH_FLAGS_UNAVAILABLE");
  if (flags.data.length !== 2) return { enabled: false, processed: 0 };

  const sender = await authorizedSender();
  if (!sender) return { enabled: false, processed: 0 };
  const { data, error } = await db.rpc("claim_delivery_notification_batch");
  if (error) throw new Error("PUSH_OUTBOX_UNAVAILABLE");
  const batch = batchSchema.parse(data);
  const updates = await Promise.all(batch.map(async (event) => {
    const result = await processEntry(db, sender, event).catch(() => "retry");
    const retry = result === "retry" && event.attempts < 5;
    const update = retry
      ? { available_at: new Date(Date.now() + 15_000 * 2 ** (event.attempts - 1)).toISOString(), result }
      : { finished_at: new Date().toISOString(), result: result === "retry" ? "attempts_exhausted" : result };
    const { error: updateError } = await db.from("delivery_notification_outbox").update(update)
      .eq("id", event.id).eq("attempts", event.attempts).is("finished_at", null);
    return !updateError;
  }));

  await db.from("delivery_notification_outbox").delete()
    .lt("finished_at", new Date(Date.now() - 7 * 86_400_000).toISOString());
  return { enabled: true, processed: updates.filter(Boolean).length };
}
