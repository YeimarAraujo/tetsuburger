"use server";

import { z } from "zod";
import { checkStaff } from "@/features/auth/guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { wakeDispatcher } from "./dispatch-push";
import { pushConfig } from "./push-config";
import { iosLabel } from "./ios-alerts";

export async function inspectPush() {
  if (!(await checkStaff()).ok) throw Error("Sin acceso");
  const db = createAdminClient();
  const [flags,drivers,devices,web,ios,signals,fixes,jobs,events] = await Promise.all([
    db.from("settings").select("key").in("key",["delivery_module_enabled","delivery_push_enabled"]).eq("value","true"),
    db.from("couriers").select("id,name,available").eq("active",true).not("auth_user_id","is",null).order("name"),
    db.from("delivery_devices").select("id,courier_id"),
    db.from("delivery_devices").select("id").like("token","web:%"),
    db.from("delivery_devices").select("id").like("token","ios:%"),
    db.from("delivery_ios_status").select("courier_id,mode,realtime,pwa_priority,reported_at"),
    db.from("delivery_latest_locations").select("courier_id,captured_at"),
    db.from("delivery_assignments").select("id,order_id,courier_id,version,received_at,accepted_at,departed_at").eq("status","ASSIGNED").neq("mode","EXTERNAL_MANUAL").is("handed_at",null),
    db.from("delivery_notification_outbox").select("assignment_id,assignment_version,device_id,provider,attempts,result,detail,created_at,finished_at").is("lab_id",null).eq("kind","ASSIGNED").order("created_at",{ascending:false}).limit(500),
  ]);
  if(flags.error||drivers.error||devices.error||web.error||fixes.error||jobs.error||events.error) throw Error("Diagnóstico no disponible");
  const webIds = new Set(web.data.map(d=>d.id));
  if(ios.error) throw Error("Diagnóstico no disponible");
  const iosIds=new Set(ios.data.map(d=>d.id));
  const registered = devices.data.map(d=>({...d,platform:webIds.has(d.id)?"PWA":iosIds.has(d.id)?"iOS":"Android"}));
  return {
    enabled:flags.data.length===2,
    config:pushConfig(),
    drivers:drivers.data.map(d=>({
      ios:(()=>{
        const report=signals.data?.find(s=>s.courier_id===d.id);
        if(!report)return null;
        const recent=Date.now()-Date.parse(report.reported_at)<120000;
        return recent ? {label:(iosLabel(report.mode) ?? "iPhone") + (report.pwa_priority ? " · Prioridad a la PWA" : ""),connection:report.realtime?"Tiempo real conectado":"Actualización periódica"} : {label:"iPhone · Sin reporte reciente",connection:null};
      })(),
      id:d.id,name:d.name,platforms:registered.filter(x=>x.courier_id===d.id).map(x=>x.platform),
      gps:!d.available?"Fuera de turno":fixes.data.some(f=>f.courier_id===d.id && Date.now()-Date.parse(f.captured_at)<90000)?"GPS activo":"Sin GPS reciente"
    })),
    jobs:jobs.data.map(j=>{
      const rows=events.data.filter(e=>e.assignment_id===j.id&&e.assignment_version===j.version);
      const latest=rows.filter((r,i)=>r.device_id===null||rows.findIndex(o=>o.device_id===r.device_id)===i);
      const retry=!j.accepted_at&&registered.some(d=>d.courier_id===j.courier_id&&!rows.some(r=>r.device_id===d.id&&(!r.finished_at||r.result==="sent"||Date.now()-Date.parse(r.created_at)<30000)));
      return {...j,retry,events:latest.map(e=>({platform:e.provider,attempts:e.attempts,result:e.result,detail:e.detail}))};
    })
  };
}

export async function retryPush(input:unknown){
  if(!(await checkStaff()).ok) return "Sesión sin permisos";
  const args=z.object({id:z.uuid(),version:z.number().int(),courier:z.uuid()}).safeParse(input);
  if(!args.success)return "Asignación inválida";
  const {id,version,courier}=args.data;
  const {data,error}=await createAdminClient().rpc("retry_dispatch_notice",{p_assignment:id,p_version:version,p_courier:courier});
  if(error)return "No se pudo reintentar";
  if(!data)return "Sin avisos pendientes de reenvío o el pedido cambió";
  wakeDispatcher();
  return "Reintento en cola";
}
