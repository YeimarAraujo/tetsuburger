import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { it, expect, vi } from "vitest";
import {ticket} from "../../components/admin/orders/kitchen-ticket";
import type {BoardOrder} from "@/components/admin/orders/orders-board";

vi.mock("@/components/ui/button",()=>({Button:vi.fn()}));
vi.mock("@/lib/addons",()=>import("../../lib/addons"));
vi.mock("@/lib/format",()=>import("../../lib/format"));
vi.mock("@/features/orders/consumption-actions",()=>({getOrderConsumptionBreakdown:vi.fn()}));

it("la alerta abre el pedido incluso sin ventanas de reparto abiertas",async()=>{
  const listeners:Record<string,(e:unknown)=>Promise<void>>={};
  const showNotification=vi.fn(), openWindow=vi.fn();
  runInNewContext(readFileSync("public/reparto-sw.js","utf8"),{self:{
    addEventListener:(type:string,fn:typeof listeners[string])=>{listeners[type]=fn},
    clients:{matchAll:async()=>[],openWindow},registration:{showNotification}
  }});
  const data={id:"11223344-1234-4567-8901-112233445566",event:"ASSIGNED"};
  const waitUntil=(p:Promise<void>)=>p;
  await listeners.push({data:{json:()=>data},waitUntil});
  expect(showNotification).toHaveBeenCalledWith("Tetsu Delivery",expect.objectContaining({tag:data.id+":ASSIGNED",renotify:false}));
  await listeners.notificationclick({notification:{data,close:vi.fn()},waitUntil});
  expect(openWindow).toHaveBeenCalledWith("/reparto#"+data.id);
});

it.each(["Cocina","Despacho"] as const)("prioridad y ancho térmico de %s",mode=>{
  const lines:string[]=[];
  const ctx={measureText:(s:string)=>({width:s.length*12}),fillRect:vi.fn(),fillText:(s:string)=>lines.push(s)};
  vi.stubGlobal("document",{createElement:()=>({getContext:()=>ctx,toDataURL:()=>"data:image/png;base64,AQ=="})});
  try{
    const order={order_number:12,customer_name:"Ana López",customer_phone:"3001234567",customer_address:"Calle 38, Barrio: Centro",notes:"Torre "+ "A".repeat(90),delivery_type:"DOMICILIO",created_at:"2026-12-17T12:00:00Z",items:[{product_name:"Doble",quantity:2,order_item_addons:[{addon_name:"Queso",quantity:2}]}]} as unknown as BoardOrder;
    const file=ticket(order,mode,["Sin cebolla"],"Pedro");
    expect(file.type).toBe("image/png");
    expect(lines.every(l=>l.length*12<=358)).toBe(true);
    const text=lines.join(" ");
    for(const s of ["Ana López","3001234567","Barrio: Centro","Queso","Sin cebolla","Pedro","Torre","2 x Doble"])expect(text).toContain(s);
    expect(text.indexOf("Ana López")<text.indexOf("Doble")).toBe(mode==="Despacho");
  }finally{vi.unstubAllGlobals()}
});
