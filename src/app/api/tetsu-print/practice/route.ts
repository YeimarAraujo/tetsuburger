// Exclusivamente para Next.js local. Nunca escribe en Supabase ni usa service_role.
import { z } from "zod";
import { createHash } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { practiceOrder } from "../../../../features/orders/training";
import { customerTicketLines, kitchenTicketLines } from "../../../../features/orders/kitchen-ticket-lines";

export const runtime = "nodejs";
const LOCAL = "http://127.0.0.1:47652";
const LIMIT = 8192;
const safeName = z.string().trim().min(1).max(100)
  .refine(s => !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(s));
const inputSchema = z.object({
  jobId: z.uuid().optional(),
  document: z.enum(["customer","internal"]).optional(),
  number: z.number().int().min(1).max(999999999),
  created: z.iso.datetime({ offset: true }),
  items: z.array(z.object({
    name: safeName,
    quantity: z.number().int().min(1).max(20),
    price: z.number().nonnegative().max(10000000),
    gift: z.boolean().optional(),
    addons:z.array(z.object({
      name:safeName, price:z.number().nonnegative().max(10000000),
      quantity:z.number().int().min(1).max(20),
      target:z.enum(["EACH","HAMBURGUESA","PERRO"]).optional(),
      components:z.number().int().min(1).max(20).optional(),
    }).strict()).max(8).default([]),
  }).strict()).min(1).max(10),
  details:z.object({
    delivery:z.enum(["DOMICILIO","LOCAL","RECOGIDA"]),
    method:z.enum(["EFECTIVO","TRANSFERENCIA","MIXTO"]),
    cash:z.number().nonnegative().max(1000000000).nullable(),
    transfer:z.number().nonnegative().max(1000000000).nullable(),
    fee:z.number().nonnegative().max(1000000000),
    pending:z.boolean(),
    subtotal:z.number().nonnegative().max(1000000000),
    total:z.number().nonnegative().max(1000000000),
    adjustment:z.number().min(-1000000000).max(1000000000),
  }).strict().optional(),
}).strict();
const jobSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{32}$/),
  created: z.boolean(),
  job: z.object({status:z.enum(["pending","printing","sent","confirmed","failed","unknown","cancelled"])}),
});
const attempts = new Map<string, { reset:number; count:number }>();
function allow(actor:string) {
  const now=Date.now();
  for (const [id,v] of attempts) if (v.reset <= now) attempts.delete(id);
  const entry=attempts.get(actor) ?? {reset:now+60000,count:0};
  if (entry.count>=12 || (!attempts.has(actor) && attempts.size>=100)) return false;
  entry.count++;
  attempts.set(actor,entry);
  return true;
}
const answer = (value:unknown,status=200) => Response.json(value,{status,headers:{
  "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff",
}});
async function read(request:Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim()!=="application/json") throw Error();
  const reader=request.body?.getReader();
  if (!reader) throw Error();
  const chunks:Uint8Array[]=[]; let count=0;
  try {
    while (true) {
      const {value,done}=await reader.read();
      if (done) break;
      count+=value.byteLength;
      if (count>LIMIT) { await reader.cancel(); throw Error(); }
      chunks.push(value);
    }
    return inputSchema.parse(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks))));
  } finally { reader.releaseLock(); }
}
export async function POST(request:Request) {
  if (process.env.NODE_ENV!=="development" || process.env.VERCEL) return answer({error:"Ensayo físico solo disponible en desarrollo local."},404);
  const host=request.headers.get("host")??"";
  if (!/^(127\.0\.0\.1|localhost):[0-9]{1,5}$/.test(host) ||
      request.headers.get("origin")!==`http://${host}`) return answer({error:"Origen local requerido."},403);
  const token=process.env.TETSU_PRINT_PRACTICE_TOKEN??"";
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) return answer({error:"Configura el token de Tetsu Print Ensayo en PowerShell."},503);
  let input:z.infer<typeof inputSchema>;
  try { input=await read(request); } catch { return answer({error:"Datos de ensayo inválidos."},400); }
  try {
    const supabase=await createClient();
    const {data:{user},error:authError}=await supabase.auth.getUser();
    if (authError || !user) return answer({error:"No autorizado."},401);
    const {data,error}=await supabase.from("profiles").select("roles(name)").eq("id",user.id).maybeSingle();
    const role=(data as unknown as {roles?:{name?:string}}|null)?.roles?.name;
    if (error || (role!=="ADMIN" && role!=="OPERADOR")) return answer({error:"No autorizado."},403);
    if (!allow(user.id)) return answer({error:"Espera un minuto antes de consultar o encolar otra prueba."},429);
    const total=input.details?.total??Math.round(input.items.reduce((sum,i)=>sum+(i.gift?0:i.price*i.quantity),0)*100)/100;
    const details=input.details;
    const {document: requestedDocument, ...originalInput}=input;
    const internal=requestedDocument==="internal";
    // Mantén el identificador anterior para ensayos de cliente.
    const h=createHash("sha256").update(user.id).update(JSON.stringify(originalInput)).digest("hex");
    const testId=input.jobId??[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20,32)].join("-");
    // Nunca aceptamos pedidos, teléfonos, direcciones, notas o destinatarios reales.
    // La fecha y el ID del ensayo son estables para que reintentar no duplique papel.
    const order=practiceOrder({
      lines:input.items.map((i,n)=>({product:{id:"ensayo-"+n,name:i.name,price:i.price},quantity:i.quantity,
        addons:i.addons.map((a,k)=>({...a,id:"ensayo-adicional-"+k}))})),
      customerName:"Cliente de prueba",customerPhone:"3000000000",address:"Destino de ensayo",barrio:"Ensayo",
      courier:"",deliveryType:details?.delivery??"DOMICILIO",paymentMethod:details?.method??"EFECTIVO",cash:details?.cash??null,
      notes:"SOLO ENSAYO. NO DESPACHAR NI COBRAR.",fee:details?.fee??0,total,subtotal:details?.subtotal??total,pending:details?.pending??false,subsidy:0,
    },input.number,[],input.created).order;
    const receiptOrder={...order,status:"CONFIRMADO" as const,
      transfer_amount:details?.transfer??order.transfer_amount,
      final_adjustment:details?.adjustment??order.final_adjustment,
      items:order.items.map((i,n)=>({...i,is_gift:input.items[n].gift??false})),
    };
    const lines=(internal ? kitchenTicketLines(receiptOrder,[],undefined,"Comanda")
      : customerTicketLines(receiptOrder,[],undefined)).filter(l=>!l.text.startsWith("COBRAR "));
    lines.push({text:"SOLO ENSAYO · NO COBRAR",size:20,center:true,invert:true});
    const headers={Authorization:"Bearer "+token};
    // Comprobamos explícitamente que es el perfil aislado, no el agente de producción ni DEMO.
    const health=await fetch(LOCAL+"/health",{headers,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(4000)});
    if (!health.ok) return answer({error:"No se pudo vincular Tetsu Print Ensayo."},503);
    const info:z.infer<typeof healthSchema>=healthSchema.parse(await health.json());
    if (!info.practice || info.demo) return answer({error:"Abre la aplicación en modo ENSAYO físico."},503);
    const res=await fetch(LOCAL+"/practice-jobs",{
      method:"POST",headers:{...headers,"Content-Type":"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000),
      body:JSON.stringify({external_id:(internal?"practice-internal:":"practice:")+testId,format:internal?"internal-v3":"customer-v2",lines}),
    });
    if (res.status===409) return answer({error:"El ensayo ya tiene una copia con otros datos. Revisa el historial o crea otro ensayo."},409);
    if (res.status===400) return answer({error:"Formato no admitido. Verifica que el agente de ensayo sea v0.4.3 y que el recibo no sea demasiado largo."},422);
    if (!res.ok) return answer({error:"No se confirmó la solicitud. Consulta Tetsu Print Ensayo antes de repetir."},503);
    const job=jobSchema.parse(await res.json());
    return answer({id:job.id,created:job.created,status:job.job.status});
  } catch {
    return answer({error:"Tetsu Print Ensayo no disponible. Revisa el historial antes de repetir."},503);
  }
}
const healthSchema=z.object({practice:z.boolean(),demo:z.boolean()});
