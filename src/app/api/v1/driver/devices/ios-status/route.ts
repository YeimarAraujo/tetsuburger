import { z } from "zod";
import { driverRoute, requireDriver, DriverApiError } from "@/features/delivery/driver-api";
import { appleWebPattern, iosMode } from "@/features/delivery/ios-alerts";
import { pushConfig } from "@/features/delivery/push-config";
import { rateLimit } from "@/lib/rate-limit";

export const POST = driverRoute(async request => {
  const {db,courier} = await requireDriver(request);
  const input = z.object({mode:iosMode,realtime:z.boolean()}).safeParse(await request.json().catch(()=>null));
  if(!input.success) throw new DriverApiError(422,"INVALID_STATUS","Estado de avisos inválido.");
  const limit=await rateLimit("delivery-ios:"+courier.id,{windowMs:60000,max:15},{failClosed:true});
  if(!limit.allowed) throw new DriverApiError(429,"RATE_LIMITED","Espera un momento.");
  const [web,flags] = await Promise.all([
    db.from("delivery_devices").select("id").eq("courier_id",courier.id).like("token",appleWebPattern).limit(1),
    db.from("settings").select("key").in("key",["delivery_module_enabled","delivery_push_enabled"]).eq("value","true"),
  ]);
  if(web.error||flags.error) throw new DriverApiError(503,"STATUS_FAILED","Avisos sin verificar.");
  const pwa=!!web.data.length && flags.data.length===2 && pushConfig().web;
  const {error}=await db.from("delivery_ios_status").upsert({
    courier_id:courier.id,...input.data,pwa_priority:pwa,reported_at:new Date().toISOString()
  });
  return {pwa,reported:!error};
});
