import { dedicationLines, dedicationSchema } from "../../../features/orders/dedication";
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { customerTicketLines, kitchenTicketLines } from "../../../features/orders/kitchen-ticket-lines";
import type { BoardOrder } from "@/components/admin/orders/orders-board";

export const runtime = "nodejs";
const LIMIT = 2048;
const message = z.discriminatedUnion("action", [
  z.object({action: z.literal("claim"), protocol: z.union([z.literal(2), z.literal(3)])}).strict(),
  z.object({action: z.literal("report"), id: z.string().uuid(), token: z.string().uuid(),
    status: z.enum(["sent","confirmed","failed","unknown","cancelled"])}).strict(),
]);
const response = (body: unknown, status=200) => Response.json(body, {
  status, headers: {"Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff"},
});

function authorized(request: Request) {
  const expected = process.env.TETSU_PRINT_TOKEN_SHA256 ?? "";
  const match = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("authorization") ?? "");
  if (!match || !/^[a-f0-9]{64}$/.test(expected)) return false;
  return timingSafeEqual(createHash("sha256").update(match[1],"utf8").digest(), Buffer.from(expected,"hex"));
}

async function readBounded(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") throw Error();
  const reader = request.body?.getReader();
  if (!reader) throw Error();
  let size=0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const {value,done}=await reader.read();
      if (done) break;
      size+=value.byteLength;
      if (size>LIMIT) { await reader.cancel(); throw Error(); }
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
  } finally { reader.releaseLock(); }
}

export async function POST(request: Request) {
  // Never consume the real queue through localhost or a preview deployment.
  if (process.env.NODE_ENV === "development" || process.env.VERCEL_ENV === "preview") return response({error:"Cola real no disponible en ensayo"},404);
  if (!authorized(request)) return response({error:"No autorizado"},401);
  let input: z.infer<typeof message>;
  try { input = message.parse(await readBounded(request)); }
  catch { return response({error:"Solicitud inválida"},400); }
  try {
    const admin = createAdminClient();
    if (input.action==="report") {
      const {data,error}=await admin.rpc("print_report",{p_job:input.id,p_dispatch:input.token,p_status:input.status});
      if (error) return response({error:"Servicio no disponible"},503);
      return data===true ? response({ok:true}) : response({error:"Estado no aceptado"},409);
    }
    const {data,error}=input.protocol===3
      ? await admin.rpc("print_claim_document",{p_allow_internal:true})
      : await admin.rpc("print_claim");
    if (error) return response({error:"Servicio no disponible"},503);
    if (!data) return response({job:null});
    try {
      const order=data.order as BoardOrder;
      if (order.origin === "PRUEBA" || !Array.isArray(order.items) || !order.items.length) throw Error();
      // Versiones v2 solo reciben cliente. Una comanda nunca se convierte
      // silenciosamente en recibo del cliente.
      const document=data.document_type ?? "customer";
      if (document === "dedication") {
        if (input.protocol !== 3) throw Error();
        const { data: card, error } = await admin.from("order_dedications")
          .select("content").eq("order_id", order.id).single();
        if (error) throw Error();
        const lines = dedicationLines(dedicationSchema.parse(card.content));
        return response({job:{id:data.id,token:data.token,number:String(order.order_number),format:"internal-v3",lines}});
      }
      if (document!=="customer" && document!=="internal") throw Error();
      if (document==="internal" && input.protocol!==3) throw Error();
      const lines=document==="internal"
        ? kitchenTicketLines(order,data.changes,data.courier ?? undefined,"Comanda")
        : customerTicketLines(order,data.changes,data.courier ?? undefined);
      if (data.kind==="copy" || ["ENTREGADO","EN_CAMINO"].includes(order.status)) lines.unshift({text:"COPIA · VERIFICAR",size:24,center:true,invert:true});
      // No se envían filas de base de datos, identificadores del cliente ni imágenes.
      if (lines.length>350 || JSON.stringify(lines).length>48000) throw Error();
      return response({job:{id:data.id,token:data.token,number:String(order.order_number),format:document==="internal" ? "internal-v3" : "customer-v2",lines}});
    } catch {
      await admin.rpc("print_report",{p_job:data.id,p_dispatch:data.token,p_status:"failed"});
      return response({error:"Comanda no procesable"},422);
    }
  } catch {
    return response({error:"Servicio no disponible"},503);
  }
}
