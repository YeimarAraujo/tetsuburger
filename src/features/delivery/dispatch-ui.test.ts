import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { it, expect, vi } from "vitest";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {KitchenTicket,TicketPreviewControls,ticket} from "../../components/admin/orders/kitchen-ticket";
import type {BoardOrder} from "@/components/admin/orders/orders-board";

const { renderedActions } = vi.hoisted(() => ({ renderedActions: new Map<string, () => void>() }));
vi.mock("@/components/ui/button",()=>({Button:({children,disabled,"aria-label":label,onClick}:{children:React.ReactNode;disabled?:boolean;"aria-label"?:string;onClick?:()=>void})=>{
  if(typeof children==="string" && onClick && !disabled) renderedActions.set(children,onClick);
  return createElement("button",{disabled,"aria-label":label},children);
}}));
vi.mock("@/lib/order-edit",()=>import("../../lib/order-edit"));
vi.mock("@/lib/payments",()=>import("../../lib/payments"));
vi.mock("@/lib/addons",()=>import("../../lib/addons"));
vi.mock("@/lib/format",()=>import("../../lib/format"));
vi.mock("@/features/orders/consumption-actions",()=>({getOrderConsumptionBreakdown:vi.fn()}));
vi.mock("@/features/orders/kitchen-ticket-lines",()=>import("../orders/kitchen-ticket-lines"));
vi.mock("@/features/orders/print-actions",()=>({enqueueKitchenPrint:vi.fn(),kitchenPrintStatus:vi.fn()}));

it.each([
  ["WEB","PENDIENTE",1,true],
  ["WEB","CONFIRMADO",1,true],
  ["MANUAL","CONFIRMADO",1,true],
  ["WEB","CANCELADO",1,false],
  ["WEB","PENDIENTE",0,false],
] as const)("comanda %s %s con %i productos", (origin,status,count,visible)=>{
  const order={origin,status,items:Array(count).fill({})} as unknown as BoardOrder;
  const html=renderToStaticMarkup(createElement(KitchenTicket,{order}));
  expect(html.includes("Comanda")).toBe(visible);
  expect(html.includes("Copia cliente")).toBe(visible);
});

it("identifica la copia informativa y evita instrucciones de recaudo",()=>{
  const lines:string[]=[];
  const ctx={measureText:(s:string)=>({width:s.length*11}),fillRect:vi.fn(),fillText:(s:string)=>lines.push(s),drawImage:vi.fn()};
  vi.stubGlobal("document",{createElement:()=>({getContext:()=>ctx,toDataURL:()=>"data:image/png;base64,AQ=="})});
  try {
    const order={order_number:12,customer_name:"Ana",customer_phone:"3001234567",origin:"WEB",status:"LISTO",delivery_type:"DOMICILIO",delivery_fee_pending:true,created_at:"2026-12-17T12:00:00Z",payment_method:"MIXTO",cash_amount:12000,transfer_amount:8000,items:[{product_name:"Combo",quantity:2,unit_price:10000}],total:20000,subtotal:20000} as unknown as BoardOrder;
    const qr={} as HTMLImageElement;
    const file=ticket(order,"Cliente",["Sin cebolla"],undefined,undefined,qr);
    expect(lines.slice(-2)).toEqual(["Escanea para ver el menú","tetsuburger.vercel.app"]);
    expect(ctx.drawImage).toHaveBeenCalledWith(qr,48,expect.any(Number),287,287);
    const content=lines.join(" ");
    expect(file.name).toBe("Pedido-cliente-12.png");
    expect(content).not.toContain("NO ES FACTURA DE VENTA");
    expect(content).not.toContain("COPIA DEL CLIENTE");
    for(const part of ["ni sustituye la factura de venta","615 y 616-1","1.6.1.4.11","4567","Sin cebolla","Efectivo","Transferencia","PROVISIONAL","Valor unitario"]) expect(content).toContain(part);
    expect(content).toContain("3001234567");
    expect(content).not.toMatch(/••••|COBRAR |Comanda interna/);
    lines.length=0;
    ticket(order,"Comanda",[],undefined,undefined,qr);
    expect(ctx.drawImage).toHaveBeenCalledTimes(1);
    expect(lines).not.toContain("Escanea para ver el menú");
  }finally{vi.unstubAllGlobals()}
});

it.each(["Comanda","Cliente"] as const)("indica solo el efectivo por cobrar en %s",mode=>{
  const lines:string[]=[];
  const ctx={measureText:(s:string)=>({width:s.length*12}),fillRect:vi.fn(),fillText:(s:string)=>lines.push(s)};
  vi.stubGlobal("document",{createElement:()=>({getContext:()=>ctx,toDataURL:()=>"data:image/png;base64,AQ=="})});
  try {
    const order={order_number:12,customer_name:"Ana",status:"LISTO",delivery_type:"RECOGIDA",created_at:"2026-12-17T12:00:00Z",total:20000,subtotal:20000,cash_amount:12000,transfer_amount:8000} as unknown as BoardOrder;
    for(const payment_method of ["EFECTIVO","MIXTO","TRANSFERENCIA"] as const){
      lines.length=0;
      ticket({...order,payment_method},mode,[]);
      expect(lines).toContain(payment_method);
      const amounts=lines.filter(s=>s.startsWith("COBRAR ")).map(s=>s.replace(/\D/g,""));
      expect(amounts).toEqual(payment_method==="TRANSFERENCIA"?[]:[payment_method==="MIXTO"?"12000":"20000"]);
    }
    lines.length=0;
    ticket({...order,id:"PRUEBA-001",origin:"PRUEBA",delivery_type:"DOMICILIO",
      payment_method:"EFECTIVO",cash_amount:null,transfer_amount:null,total:287000,subtotal:287000,
      items:[{id:"1",product_name:"Combo navideño",quantity:7,unit_price:41000,order_item_addons:[]}]},mode,[]);
    expect(lines).toContain("PRUEBA · NO PREPARAR");
    expect(lines[lines.indexOf("EFECTIVO")+1].replace(/\s/g,"")).toBe("COBRAR$287.000");
    lines.length=0;
    ticket({...order,payment_method:"MIXTO",transfer_amount:null},mode,[]);
    ticket({...order,payment_method:"EFECTIVO",status:"ENTREGADO"},mode,[]);
    expect(lines.join(" ")).not.toContain("COBRAR ");
  }finally{vi.unstubAllGlobals()}
});

it.each(["RECOGIDA","LOCAL","DOMICILIO"])("identifica la recogida en la comanda de %s",delivery_type=>{
  const lines:string[]=[];
  const ctx={measureText:(s:string)=>({width:s.length*12}),fillRect:vi.fn(),fillText:(s:string)=>lines.push(s)};
  vi.stubGlobal("document",{createElement:()=>({getContext:()=>ctx,toDataURL:()=>"data:image/png;base64,AQ=="})});
  try {
    const order={order_number:12,customer_name:"Ana",origin:"WEB",status:"PENDIENTE",delivery_type,created_at:"2026-12-17T12:00:00Z",payment_method:"TRANSFERENCIA",items:[{product_name:"Combo",quantity:1,unit_price:20000}],total:20000,subtotal:20000} as unknown as BoardOrder;
    ticket(order,"Comanda",[]);
    expect(lines.includes("RECOGER EN EL LOCAL")).toBe(delivery_type==="RECOGIDA");
    expect(lines).toContain("PENDIENTE DE CONFIRMACIÓN");
  }finally{vi.unstubAllGlobals()}
});

it("la PWA visible no solicita silencio y vibración simultáneos",async()=>{
  const listeners:Record<string,(e:unknown)=>void>={};
  const showNotification=vi.fn(),postMessage=vi.fn();
  runInNewContext(readFileSync("public/reparto-sw.js","utf8"),{self:{
    addEventListener:(name:string,fn:typeof listeners[string])=>{listeners[name]=fn},
    registration:{showNotification},clients:{matchAll:async()=>[{visibilityState:"visible",postMessage}]}
  }});
  let task:Promise<void>|undefined;
  const id="4e002f50-6157-4872-b20e-646d33d262eb";
  listeners.push({data:{json:()=>({id,lab:"123456",event:"ASSIGNED"})},waitUntil:(p:Promise<void>)=>{task=p}});
  await task;
  expect(postMessage).toHaveBeenCalledWith({lab:"123456",notice:id});
  expect(showNotification.mock.calls[0][1]).toMatchObject({silent:true});
  expect(showNotification.mock.calls[0][1]).not.toHaveProperty("vibrate");
});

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
    expect(lines).toContain("Calle 38");
    expect(lines[lines.indexOf("Calle 38")+1]).toBe("Barrio: Centro");
    const text=lines.join(" ");
    for(const s of ["Ana López","3001234567","Barrio: Centro","Queso","Sin cebolla","Pedro","Torre","2 x Doble"])expect(text).toContain(s);
    expect(text.indexOf("Ana López")<text.indexOf("Doble")).toBe(mode==="Despacho");
  }finally{vi.unstubAllGlobals()}
});


it("la salida de la cola es Comanda interna por defecto y nunca una copia cliente", async () => {
  const { kitchenTicketLines } = await import("../orders/kitchen-ticket-lines");
  const order = {
    order_number: 12, customer_name: "Ana", customer_phone: "3001234567",
    origin: "WEB", status: "CONFIRMADO", delivery_type: "DOMICILIO",
    delivery_fee_pending: true, created_at: "2026-12-17T12:00:00Z",
    payment_method: "MIXTO", cash_amount: 12000, transfer_amount: 8000,
    total: 20000, subtotal: 20000, items: [{ product_name: "Combo", quantity: 1, unit_price: 20000 }],
  } as unknown as BoardOrder;
  const internal = kitchenTicketLines(order, ["Sin cebolla"]);
  const client = kitchenTicketLines(order, ["Sin cebolla"], undefined, "Cliente", true);
  expect(internal).toEqual(kitchenTicketLines(order, ["Sin cebolla"], undefined, "Comanda"));
  expect(internal.map(l => l.text).join(" ")).toContain("3001234567");
  expect(internal.map(l => l.text).join(" ")).toContain("Comanda interna");
  expect(internal.map(l => l.text).join(" ")).not.toMatch(/COBRAR |Escanea para ver el menú/);
  expect(client.map(l => l.text).join(" ")).toContain("3001234567");
  expect(client.some(l => l.text === "Escanea para ver el menú")).toBe(true);
});

it("la copia única del cliente conserva ajustes visibles y oculta cantidades internas", async () => {
  const { customerTicketLines } = await import("../orders/kitchen-ticket-lines");
  const order={order_number:42,customer_name:"Ana",customer_phone:"3001234567",origin:"WEB",status:"CONFIRMADO",delivery_type:"RECOGIDA",created_at:"2026-12-24T12:00:00Z",payment_method:"EFECTIVO",items:[{product_name:"Combo",quantity:1,unit_price:20000}],total:20000,subtotal:20000} as unknown as BoardOrder;
  const lines=customerTicketLines(order,["Sin cebolla","Carne · 300 g en total"]);
  const text=lines.map(l=>l.text).join(" ");
  expect(text).toContain("Sin cebolla");
  expect(text).not.toContain("300 g");
  expect(text).toContain("3001234567");
  expect(text).not.toContain("••••");
  expect(text).toContain("Escanea para ver el menú");
});


it.each(["development","production"] as const)("controles de copia cliente en %s",env=>{
  vi.stubEnv("NODE_ENV",env);
  try {
    const order={origin:"WEB",status:"CONFIRMADO"} as BoardOrder;
    const props={mode:"Cliente" as const,order,cloudAllowed:env==="production",cloudBusy:false,cloudJob:null,
      onSend:vi.fn(),onRefresh:vi.fn(),onShare:vi.fn(),onClose:vi.fn()};
    const html=renderToStaticMarkup(createElement(TicketPreviewControls,props));
    expect(html).toContain(">Imprimir</button>");
    expect(html).toContain(">Compartir PNG</button>");
    expect(html).toContain('aria-label="Cerrar vista previa"');
    expect(html).not.toContain("Imprimir desde navegador");
    expect(html).not.toContain(">Cerrar</button>");
    if(env==="development") expect(html).toContain("sin cola de producción");
    else {
      const queued=renderToStaticMarkup(createElement(TicketPreviewControls,{...props,cloudJob:{id:"job",status:"queued"}}));
      expect(queued).toContain(">Consultar estado</button>");
      expect(queued).not.toContain("Reimprimir copia");
      const sent=renderToStaticMarkup(createElement(TicketPreviewControls,{...props,cloudJob:{id:"job",status:"sent"}}));
      expect(sent).toContain("Reimprimir copia");
      const pending=renderToStaticMarkup(createElement(TicketPreviewControls,{...props,cloudAllowed:false}));
      expect(pending).toContain('<button disabled="">Imprimir</button>');
    }
    const internal=renderToStaticMarkup(createElement(TicketPreviewControls,{...props,mode:"Comanda"}));
    expect(internal).toContain(">Imprimir</button>");
    expect(internal).toContain(">Compartir PNG</button>");
    expect(internal).not.toContain("Imprimir desde navegador");
    if(env==="production") {
      const sent=renderToStaticMarkup(createElement(TicketPreviewControls,{...props,mode:"Comanda",cloudJob:{id:"job",status:"sent"}}));
      expect(sent).toContain("Reimprimir comanda");
    }
  }finally{vi.unstubAllEnvs();}
});

it("la comanda interna no dibuja logo ni QR, ni reserva espacio para ellos",()=>{
  const lines:string[]=[];
  const ctx={measureText:(s:string)=>({width:s.length*12}),fillRect:vi.fn(),fillText:(s:string)=>lines.push(s),drawImage:vi.fn()};
  let canvas={width:0,height:0,getContext:()=>ctx,toDataURL:()=>"data:image/png;base64,AQ=="};
  const createElement=vi.fn(()=>canvas);
  vi.stubGlobal("document",{createElement});
  try {
    const order={order_number:12,customer_name:"Ana",origin:"WEB",status:"CONFIRMADO",delivery_type:"LOCAL",created_at:"2026-12-17T12:00:00Z",payment_method:"EFECTIVO",items:[{product_name:"Combo",quantity:1,unit_price:20000}],total:20000,subtotal:20000} as unknown as BoardOrder;
    ticket(order,"Comanda",[]);
    const height=canvas.height;
    const firstLines=[...lines];
    lines.length=0;
    createElement.mockClear();
    canvas={...canvas,height:0};
    ticket(order,"Comanda",[],undefined,{naturalWidth:180,naturalHeight:180} as HTMLImageElement,{} as HTMLImageElement);
    expect(canvas.height).toBe(height);
    expect(lines).toEqual(firstLines);
    expect(createElement).toHaveBeenCalledTimes(1);
    expect(ctx.drawImage).not.toHaveBeenCalled();
  }finally{vi.unstubAllGlobals()}
});

it("el botón Imprimir de comanda interna en admin llama al envío Tetsu Print",()=>{
  vi.stubEnv("NODE_ENV","production");
  renderedActions.clear();
  try {
    const onSend=vi.fn(), onRefresh=vi.fn(), onShare=vi.fn(), onClose=vi.fn();
    const order={origin:"MANUAL",status:"CONFIRMADO"} as BoardOrder;
    const props={mode:"Comanda" as const, order,cloudAllowed:true,cloudBusy:false,cloudJob:null,onSend,onRefresh,onShare,onClose};
    const html=renderToStaticMarkup(createElement(TicketPreviewControls,props));
    expect(html).not.toContain("Imprimir desde navegador");
    expect(renderedActions.has("Imprimir")).toBe(true);
    renderedActions.get("Imprimir")?.();
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onRefresh).not.toHaveBeenCalled();
    renderToStaticMarkup(createElement(TicketPreviewControls,{...props,cloudJob:{id:"internal-job",status:"sent"}}));
    renderedActions.get("Reimprimir comanda")?.();
    expect(onSend).toHaveBeenLastCalledWith("internal-job");
  } finally {renderedActions.clear();vi.unstubAllEnvs()}
});
