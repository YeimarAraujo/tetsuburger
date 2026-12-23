"use client";
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import {Bell,RefreshCw} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {inspectPush,retryPush} from "@/features/delivery/push-admin";

type Snapshot=Awaited<ReturnType<typeof inspectPush>>;
function useSnapshot(){
  const [data,set]=useState<Snapshot>();
  const [failed,fail]=useState(false);
  const pending=useRef(false);
  const refresh=useCallback(async()=>{
    if(document.hidden||pending.current)return;
    pending.current=true;
    try{set(await inspectPush());fail(false);}catch{fail(true);}finally{pending.current=false;}
  },[]);
  useEffect(()=>{
    const initial=setTimeout(refresh,0);
    const tick=setInterval(refresh,15000);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{clearTimeout(initial);clearInterval(tick);document.removeEventListener("visibilitychange",refresh);};
  },[refresh]);
  return {data,failed,refresh};
}
const PushContext=createContext<ReturnType<typeof useSnapshot>|null>(null);

export function PushProvider({children}:{children:ReactNode}){
  const state=useSnapshot();
  return <PushContext.Provider value={state}>{children}</PushContext.Provider>;
}

export function PushOverview(){
  const {data,failed,refresh}=useSnapshot();
  return <div className="border-b p-4">
    <div className="flex items-center gap-2 text-sm font-semibold"><Bell className="size-4 text-primary"/>Avisos de pedidos
    <Button className="ml-auto" size="sm" variant="outline" onClick={()=>void refresh()}><RefreshCw/>Actualizar</Button></div>
    {failed?<p role="alert">No se pudo consultar el diagnóstico.</p>:!data?<p>Consultando dispositivos…</p>:<>
      <div className="my-3 flex flex-wrap gap-2 text-xs">
        {[["Envío activo",data.enabled],["Firebase",data.config.android],["Web Push",data.config.web],["Clave de reintentos",data.config.worker]].map(([label,ok])=>
          <span key={String(label)} className={"rounded-full px-3 py-1 "+(ok?"bg-emerald-100 text-emerald-900":"bg-amber-100 text-amber-900")}>{label} · {ok?"Sí":"No"}</span>)}
      </div>
      <p className="text-xs text-muted-foreground">La configuración se valida en el servidor. Confirma la recepción desde una prueba en cada teléfono.</p>
      {!data.drivers.length&&<p>Sin domiciliarios activos con cuenta.</p>}
      {data.drivers.map(d=><div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-muted/60 p-3 text-xs" key={d.id}>
        <strong className="mr-auto text-sm">{d.name}</strong><span>{d.gps}</span>
        {d.ios && <span className="rounded-lg bg-background px-2 py-1">{d.ios.label}{d.ios.connection && " · "+d.ios.connection}</span>}
        <span className={d.platforms.length?"font-semibold":"text-muted-foreground"}>{d.platforms.length?d.platforms.join(" · "):"Sin registro de avisos remotos"}</span>
      </div>)}
    </>}
  </div>;
}

const labels:Record<string,string>={sent:"Proveedor aceptó",expired:"Aviso vencido",retry:"Reintento programado",invalid_device:"Dispositivo caducado",attempts_exhausted:"Intentos agotados",rejected:"Aviso rechazado"};
export function AssignmentPush({order,driver,preview=false}:{order:string;driver:string;preview?:boolean}){
  const state=useContext(PushContext);
  const [busy,setBusy]=useState(false);
  const job=state?.data?.jobs.find(j=>j.order_id===order&&j.courier_id===driver);
  const refresh=state?.refresh;
  useEffect(()=>{
    if(preview||!refresh)return;
    const t=setTimeout(refresh,1200);
    return ()=>clearTimeout(t);
  },[order,driver,preview,refresh]);
  if(!state||!driver||driver==="external")return null;
  if(state.failed)return <small>Avisos sin verificar</small>;
  const data=state.data;
  if(!data)return null;
  const d=data.drivers.find(x=>x.id===driver);
  const warning=!data.enabled?"Avisos pausados":!d?.platforms.length?(d?.ios?.label ?? "Sin dispositivo registrado"):!d.platforms.some(p=>p==="PWA"?data.config.web:data.config.android)?"Proveedor sin configurar":null;
  if(preview)return warning?<small className="text-amber-700">⚠ {warning} · Avisa al domi directamente.</small>:null;
  return <div className="space-y-1 text-xs">
    {warning&&<p className="font-medium text-amber-700">{warning}</p>}
    {job?.events.map((e,i)=><p key={i}>{e.platform??"Aviso"} · {labels[e.result]??"En cola"}{e.detail?" · "+e.detail:""} · {e.attempts} intentos</p>)}
    {job?.received_at&&<p className="font-medium text-emerald-700">Pedido recibido en la app</p>}
    {job?.retry&&!warning&&<Button size="sm" variant="outline" disabled={busy} onClick={async()=>{
      setBusy(true);
      try{toast.info(await retryPush({id:job.id,version:job.version,courier:driver}));await refresh?.();}
      catch{toast.error("No se pudo reintentar");}finally{setBusy(false);}
    }}><RefreshCw/>Reintentar aviso</Button>}
  </div>;
}
