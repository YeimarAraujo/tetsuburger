"use client";
import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { BoardOrder } from "./orders-board";

const labels:Record<string,string>={
  pending:"En cola · verifica que está activa",
  printing:"Enviando por Bluetooth",
  sent:"Enviada · verifica el papel",
  confirmed:"Impresión confirmada",
  failed:"Fallida · revisa el agente",
  unknown:"Resultado incierto · comprueba el papel",
  cancelled:"Cancelada",
};
export function LocalPracticePrint({order,jobId,document,children}:{order:BoardOrder;jobId?:string;document:"customer"|"internal";children?:ReactNode}) {
  const lock=useRef(false);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState<string|null>(null);
  const [error,setError]=useState<string|null>(null);
  if (process.env.NODE_ENV!=="development") return null;
  async function send() {
    if (lock.current) return;
    if (!status && !window.confirm("Enviar este documento de ensayo a la impresora física. No preparar ni cobrar. ¿Continuar?")) return;
    lock.current=true;setBusy(true);setError(null);
    try {
      const response=await fetch("/api/tetsu-print/practice",{
        method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",
        body:JSON.stringify({jobId,document,number:order.order_number,created:order.created_at,
          items:order.items.map(i=>({name:i.product_name,quantity:i.quantity,price:Number(i.unit_price),gift:Boolean(i.is_gift),
            addons:(i.order_item_addons??[]).map(a=>({name:a.addon_name,price:Number(a.addon_price),
              quantity:a.quantity??1,target:a.target??undefined,components:a.components_qty??undefined}))})),
          details:{
            delivery:order.delivery_type,method:order.payment_method,
            cash:order.cash_amount==null?null:Number(order.cash_amount),
            transfer:order.transfer_amount==null?null:Number(order.transfer_amount),
            fee:Number(order.delivery_fee??0),pending:Boolean(order.delivery_fee_pending),
            subtotal:Number(order.subtotal),total:Number(order.total),adjustment:Number(order.final_adjustment??0),
          }}),
      });
      const result=await response.json();
      if (!response.ok) setError(typeof result.error==="string"?result.error:"No se confirmó la solicitud.");
      else setStatus(labels[result.status]??"Estado desconocido · revisa el agente");
    } catch {setError("Respuesta no recibida. Revisa el agente; consultar el mismo ensayo no crea otra copia.");}
    finally {lock.current=false;setBusy(false);}
  }
  return <>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" type="button" className="flex-1" disabled={busy} onClick={()=>void send()}>
        {busy?"Consultando…":status?"Consultar estado":"Imprimir"}
      </Button>
      {children}
    </div>
    {status&&<p className="text-xs" role="status">{status}</p>}
    {error&&<p className="text-xs text-destructive" role="alert">{error}</p>}
    <p className="text-xs text-muted-foreground">Ensayo local · datos ficticios · sin cola de producción.</p>
  </>;
}
