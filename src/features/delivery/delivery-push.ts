import "server-only";
import { createSign } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";

import * as webpush from "web-push";
import { subscription } from "./web-subscription";
import { appleWebPattern } from "./ios-alerts";
import { pushConfig } from "./push-config";
function vapid() {
  const publicKey = process.env.NEXT_PUBLIC_DELIVERY_VAPID_KEY;
  const privateKey = process.env.DELIVERY_VAPID_PRIVATE_KEY;
  const subject = process.env.DELIVERY_VAPID_SUBJECT;
  return publicKey && privateKey && subject
    ? { publicKey, privateKey, subject }
    : null;
}
const pushText = {
  OFFERED: "Hay un domicilio disponible.",
  ASSIGNED: "Te asignaron un domicilio.",
  READY: "El pedido está listo para recoger.",
  REASSIGNED: "El domicilio fue reasignado.",
  CANCELLED: "El domicilio fue cancelado.",
} as const;

const batchSchema = z.array(
  z.object({
    id: z.uuid(),
    assignment_id: z.uuid().nullable(),
    lab_id: z.uuid().nullable(),
    provider: z.string().nullable(),
    device_id: z.uuid().nullable(),
    courier_id: z.uuid(),
    kind: z.enum(["OFFERED", "ASSIGNED", "READY", "REASSIGNED", "CANCELLED"]),
    assignment_version: z.number().int(),
    attempts: z.number().int().positive(),
    created_at: z.iso.datetime({ offset: true }),
  }),
);

type QueueRow = z.infer<typeof batchSchema>[number];
type BatchEntry = QueueRow & { assignment_id: string; lab?: string; detail?: string };
type Sender = { project: string; bearer: string };
type Database = ReturnType<typeof createAdminClient>;

let credential: { token: Sender; expiration: number } | null = null;
const oauthUrl = "https://oauth2.googleapis.com/token";

async function authorizedSender(): Promise<Sender | null> {
  const project = process.env.FIREBASE_PROJECT_ID?.trim();
  const email = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const key = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!project || !/^[a-z0-9-]+$/.test(project) || !email || !key) return null;
  if (credential && credential.expiration > Date.now() + 60_000)
    return credential.token;

  const issued = Math.floor(Date.now() / 1000);
  const claims = {
    iss: email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: oauthUrl,
    iat: issued,
    exp: issued + 3600,
  };
  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", typ: "JWT" }),
  ).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const unsigned = `${header}.${payload}`;
  const signature = createSign("RSA-SHA256")
    .update(unsigned)
    .sign(key, "base64url");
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
  const token = z
    .object({
      access_token: z.string().min(1),
      expires_in: z.number().positive(),
    })
    .parse(await response.json());
  credential = {
    token: { project, bearer: token.access_token },
    expiration: Date.now() + token.expires_in * 1000,
  };
  return credential.token;
}

async function sendPush(sender: Sender, token: string, event: BatchEntry) {
  const response = await fetch(
    `https://fcm.googleapis.com/v1/projects/${sender.project}/messages:send`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sender.bearer}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          token: token.startsWith("ios:") ? token.slice(4) : token,
          ...(token.startsWith("ios:") ? {apns:{
            headers:{"apns-push-type":"alert","apns-priority":"10","apns-collapse-id":event.id,
              "apns-expiration":String(Math.floor(Date.parse(event.created_at)/1000)+(event.lab?45:300))},
            payload:{aps:{sound:"default"}}
          }} : {}),
          notification: {
            title: event.lab ? "PRUEBA · Tetsu Delivery" : "Tetsu Delivery",
            body: event.lab
              ? "Aviso de ensayo · sin entrega real"
              : pushText[event.kind],
          },
          data: {
            event_id: event.id,
            ...(event.lab ? { lab: event.lab } : {}),
            delivery_id: event.assignment_id,
            event: event.kind,
          },
          android: {
            priority: "high",
            ttl: event.lab ? "45s" : "300s",
            notification: {
              channel_id: "delivery_dispatch_v2",
              sound: "tetsu_dispatch",
              tag: event.assignment_id + ":" + event.kind,
              visibility: "PRIVATE",
            },
          },
        },
      }),
      signal: AbortSignal.timeout(3500),
      cache: "no-store",
    },
  ).catch(() => null);
  if (!response?.ok) event.detail=response ? "FCM HTTP "+response.status : "FCM sin conexión";
  if (!response || response.status === 429 || response.status >= 500)
    return "retry";
  if (response.ok) return "sent";
  if (response.status === 401 || response.status === 403) {
    credential = null;
    return "retry";
  }
  const failure = await response.json().catch(() => null);
  const invalid = z
    .object({
      error: z.object({
        details: z.array(z.object({ errorCode: z.string().optional() })),
      }),
    })
    .safeParse(failure);
  if (
    invalid.success &&
    invalid.data.error.details.some((item) => item.errorCode === "UNREGISTERED")
  ) {
    return "invalid_device";
  }
  return "rejected";
}

async function sendWeb(token: string, event: BatchEntry) {
  const vapidDetails = vapid();
  if (!vapidDetails) { event.detail="Falta VAPID";return "retry"; }
  const sub = subscription.safeParse(JSON.parse(token.slice(4)));
  if (!sub.success) return "invalid_device";
  try {
    await webpush.sendNotification(
      sub.data,
      JSON.stringify({
        id: event.assignment_id,
        event: event.kind,
        ...(event.lab ? { lab: event.lab } : {}),
        body: event.lab ? "PRUEBA · Sin entrega real" : pushText[event.kind],
      }),
      {
        vapidDetails,
        TTL: event.lab ? 45 : 300,
        urgency: "high",
        timeout: 3500,
      },
    );
    return "sent";
  } catch (error) {
    event.detail=error instanceof webpush.WebPushError ? "Web Push HTTP "+error.statusCode : "Web Push sin conexión";
    return error instanceof webpush.WebPushError &&
      [404, 410].includes(error.statusCode)
      ? "invalid_device"
      : "retry";
  }
}
async function processEntry(
  db: Database,
  sender: Sender | null,
  event: BatchEntry,
) {
  if(!event.device_id)return "invalid_device";
  if(event.lab_id){
    const lab=await db.from("dispatch_labs").select("code,state,expires_at").eq("id",event.lab_id).maybeSingle();
    if(lab.error)return "retry";
    const member=lab.data?.state?.drivers?.[event.courier_id];
    const job=lab.data?.state?.jobs?.find((j:{notice?:string})=>j.notice===event.id);
    if(!lab.data || Date.parse(lab.data.expires_at)<=Date.now() || member?.notice!==event.id ||
      member.device!==event.device_id || member.ack===event.id ||
      (member.noticeJob && (!job || job.stage!=="Asignado" || job.driver!==event.courier_id)))return "expired";
    event.lab=lab.data.code;
  }
  const [device, job, courier] = await Promise.all([
    db
      .from("delivery_devices")
      .select("token, updated_at")
      .eq("id", event.device_id)
      .eq("courier_id", event.courier_id)
      .maybeSingle(),
    event.lab_id ? {data:{status:"ASSIGNED",version:event.assignment_version,courier_id:event.courier_id,accepted_at:null,handed_at:null},error:null} : db
      .from("delivery_assignments")
      .select("status,version,courier_id,accepted_at,handed_at")
      .eq("id", event.assignment_id)
      .maybeSingle(),
    db
      .from("couriers")
      .select("id,available")
      .eq("id", event.courier_id)
      .eq("active", true)
      .not("auth_user_id", "is", null)
      .maybeSingle(),
  ]);
  if (device.error || job.error || courier.error) return "retry";
  if (
    !device.data ||
    !job.data ||
    !courier.data ||
    Date.now() - Date.parse(event.created_at) > 300_000
  )
    return "expired";

  if (event.kind === "ASSIGNED" && (job.data.accepted_at || job.data.handed_at)) return "expired";
  if (event.kind === "OFFERED") {
    if (
      !courier.data.available ||
      job.data.status !== "OFFERED" ||
      job.data.version !== event.assignment_version
    )
      return "expired";
  } else if (event.kind === "ASSIGNED" || event.kind === "READY") {
    if (
      job.data.status !== "ASSIGNED" ||
      job.data.courier_id !== event.courier_id ||
      job.data.version !== event.assignment_version
    )
      return "expired";
  }

  if (!event.lab_id && device.data.token.startsWith("ios:") && pushConfig().web) {
    const web=await db.from("delivery_devices").select("id").eq("courier_id",event.courier_id)
      .like("token",appleWebPattern).limit(1);
    if(web.error)return "retry";
    if(web.data.length){event.detail="Se priorizó la PWA de Apple";return "expired";}
  }
  if(!device.data.token.startsWith("web:")&&!sender)event.detail="Firebase sin credenciales válidas";
  const result = device.data.token.startsWith("web:")
    ? await sendWeb(device.data.token, event)
    : sender
      ? await sendPush(sender, device.data.token, event)
      : "retry";
  if (result === "invalid_device") {
    const { error } = await db
      .from("delivery_devices")
      .delete()
      .eq("id", event.device_id)
      .eq("courier_id", event.courier_id)
      .eq("updated_at", device.data.updated_at);
    if (error) return "retry";
  }
  return result;
}

export async function processDeliveryPushBatch(notice?:string) {
  const db = createAdminClient();
  const { data, error } = await db.rpc("claim_dispatch_events", {p_notice:notice??null});
  if (error) throw new Error("PUSH_OUTBOX_UNAVAILABLE");
  const batch = batchSchema.parse(data);
  const sender = batch.some(e=>e.provider!=="PWA") ? await authorizedSender().catch(() => null) : null;
  const updates = await Promise.all(
    batch.map(async (row) => {
      const event:BatchEntry={...row,assignment_id:row.assignment_id??row.id};
      if(!row.lab_id&&!row.assignment_id) throw new Error("INVALID_SCOPE");
      const result = await processEntry(db, sender, event).catch(() => "retry");
      const retry = result === "retry" && event.attempts < 5;
      const update = retry
        ? {
            available_at: new Date(
              Date.now() + 15_000 * 2 ** (event.attempts - 1),
            ).toISOString(),
            result,
          }
        : {
            finished_at: new Date().toISOString(),
            result: result === "retry" ? "attempts_exhausted" : result,
          };
      const { error: updateError } = await db
        .from("delivery_notification_outbox")
        .update({...update,detail:event.detail??(result==="retry"?"Error temporal":null)})
        .eq("id", event.id)
        .eq("attempts", event.attempts)
        .is("finished_at", null);
      return !updateError;
    }),
  );

  if(updates.some(ok=>!ok))throw new Error("PUSH_RESULTS_UNAVAILABLE");
  return {enabled:true,processed:updates.length};
}

export async function sendLabAlert(driver:string,device:string,_code:string,id:string){
  try{
    await processDeliveryPushBatch(id);
    const {data}=await createAdminClient().from("delivery_notification_outbox")
      .select("result,detail").eq("id",id).eq("courier_id",driver).not("lab_id","is",null).maybeSingle();
    if(!data)return "Dispositivo sin registrar o cola no disponible";
    if(data.result==="sent")return "Proveedor aceptó el aviso";
    if(data.result==="invalid_device")return "Dispositivo caducado · Activa avisos";
    return (data.detail??"Esperando al proveedor")+(data.result==="retry"?" · Reintento pendiente":"");
  }catch{return "No se pudo comprobar la cola de avisos";}
}
