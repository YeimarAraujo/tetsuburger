import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const {rpc, admin} = vi.hoisted(() => ({rpc:vi.fn(),admin:vi.fn()}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:admin}));
const secret="a".repeat(64), guid="11111111-1111-4111-8111-111111111111";
const token="22222222-2222-4222-8222-222222222222";
function req(body: unknown, key=secret, type="application/json") {
  return new Request("https://test.invalid/api/tetsu-print",{
    method:"POST",body:JSON.stringify(body),headers:{authorization:"Bearer "+key,"content-type":type},
  });
}
beforeEach(()=>{
  vi.stubEnv("TETSU_PRINT_TOKEN_SHA256",createHash("sha256").update(secret).digest("hex"));
  admin.mockReset().mockReturnValue({rpc});
  rpc.mockReset().mockResolvedValue({data:null,error:null});
});
afterEach(()=>vi.unstubAllEnvs());
describe("API agente Tetsu Print",()=>{
  it("bloquea la cola real desde desarrollo y Preview aun con token válido",async()=>{
    vi.stubEnv("NODE_ENV","development");
    expect((await POST(req({action:"claim",protocol:2}))).status).toBe(404);
    vi.stubEnv("NODE_ENV","production");
    vi.stubEnv("VERCEL_ENV","preview");
    expect((await POST(req({action:"claim",protocol:2}))).status).toBe(404);
    expect(admin).not.toHaveBeenCalled();
  });
  it("no reclama trabajos con una versión antigua del agente",async()=>{
    expect((await POST(req({action:"claim"}))).status).toBe(400);
    expect(admin).not.toHaveBeenCalled();
  });
  it("rechaza credenciales incorrectas antes de tocar Supabase",async()=>{
    expect((await POST(req({action:"claim",protocol:2},"b".repeat(64)))).status).toBe(401);
    expect(admin).not.toHaveBeenCalled();
  });
  it("falla cerrado si la variable no existe",async()=>{
    vi.stubEnv("TETSU_PRINT_TOKEN_SHA256","");
    expect((await POST(req({action:"claim",protocol:2}))).status).toBe(401);
    expect(admin).not.toHaveBeenCalled();
  });
  it("rechaza JSON grande, campo arbitrario y tipo incorrecto",async()=>{
    expect((await POST(req({action:"claim",protocol:2,orderId:guid}))).status).toBe(400);
    expect((await POST(req({action:"claim",protocol:2,text:"a".repeat(3000)}))).status).toBe(400);
    expect((await POST(req({action:"claim",protocol:2},secret,"text/plain"))).status).toBe(400);
    expect(admin).not.toHaveBeenCalled();
  });
  it("reclama sin permitir elegir un pedido y no cachea",async()=>{
    const result=await POST(req({action:"claim",protocol:2}));
    expect(await result.json()).toEqual({job:null});
    expect(result.headers.get("cache-control")).toContain("no-store");
    expect(rpc).toHaveBeenCalledWith("print_claim");
  });
  it("no devuelve la fila original del pedido ni metadatos internos",async()=>{
    rpc.mockResolvedValueOnce({error:null,data:{id:guid,token,kind:"copy",changes:["Sin tomate"],order:{
      id:guid,order_number:1,origin:"WEB",status:"CONFIRMADO",delivery_type:"RECOGIDA",
      payment_method:"EFECTIVO",total:18000,subtotal:18000,delivery_fee:0,created_at:"2026-12-24T19:00:00Z",
      customer_name:"Cliente",customer_phone:"3000000000", notes:"", internal_secret:"no mostrar",
      items:[{id:guid,product_name:"Hamburguesa",quantity:1,unit_price:18000,order_item_addons:[]}],
    }}});
    const r=await POST(req({action:"claim",protocol:2}));expect(r.status).toBe(200);
    const data=await r.json();
    expect(Object.keys(data.job).sort()).toEqual(["format","id","lines","number","token"]);
    expect(JSON.stringify(data)).not.toContain("internal_secret");
    expect(data.job.lines[0].text).toContain("COPIA");
    expect(JSON.stringify(data)).toContain("Sin tomate");
    expect(data.job.format).toBe("customer-v2");
    expect(JSON.stringify(data)).toContain("3000000000");
    expect(JSON.stringify(data)).not.toContain("••••");
    expect(data.job.lines.some((line:{text:string})=>line.text==="Escanea para ver el menú")).toBe(true);
  });
  it("v3 reclama comanda interna sin QR ni ocultar ajustes de insumos",async()=>{
    const job={id:guid,token,kind:"manual",document_type:"internal",changes:["Carne · 300 g en total","Sin tomate"],order:{
      id:guid,order_number:1,origin:"WEB",status:"CONFIRMADO",delivery_type:"RECOGIDA",
      payment_method:"EFECTIVO",total:18000,subtotal:18000,delivery_fee:0,created_at:"2026-12-24T19:00:00Z",
      customer_name:"Cliente",customer_phone:"3000000000",notes:"Nota de cocina",
      items:[{id:guid,product_name:"Hamburguesa",quantity:1,unit_price:18000,order_item_addons:[]}],
    }};
    rpc.mockResolvedValueOnce({error:null,data:job});
    const res=await POST(req({action:"claim",protocol:3}));
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("print_claim_document",{p_allow_internal:true});
    const data=await res.json();
    expect(data.job.format).toBe("internal-v3");
    expect(JSON.stringify(data.job.lines)).toContain("Carne · 300 g en total");
    expect(JSON.stringify(data.job.lines)).toContain("Comanda interna");
    expect(JSON.stringify(data.job.lines)).not.toContain("Escanea para ver el menú");
    rpc.mockResolvedValueOnce({error:null,data:{...job,document_type:"customer"}});
    const client=await POST(req({action:"claim",protocol:3}));
    const customer=await client.json();
    expect(customer.job.format).toBe("customer-v2");
    expect(JSON.stringify(customer.job.lines)).not.toContain("300 g");
    expect(JSON.stringify(customer.job.lines)).toContain("Escanea para ver el menú");
  });
  it("marca fallido un pedido sin productos antes del envío",async()=>{
    rpc.mockResolvedValueOnce({error:null,data:{id:guid,token,order:{items:[]}}});
    expect((await POST(req({action:"claim",protocol:2}))).status).toBe(422);
    expect(rpc).toHaveBeenLastCalledWith("print_report",{p_job:guid,p_dispatch:token,p_status:"failed"});
  });
  it("valida estados y token de despacho",async()=>{
    expect((await POST(req({action:"report",id:guid,token,status:"queued"}))).status).toBe(400);
    rpc.mockResolvedValueOnce({data:false,error:null});
    expect((await POST(req({action:"report",id:guid,token,status:"sent"}))).status).toBe(409);
    expect(rpc).toHaveBeenLastCalledWith("print_report",{p_job:guid,p_dispatch:token,p_status:"sent"});
  });
});

it("entrega solo la dedicatoria como internal-v3, incluso al reimprimir",async()=>{
  const content={to:"Ana",from:"",occasion:"",design:"Minimalista",message:"¡Disfrútalo!"};
  admin.mockReturnValue({rpc,from:()=>({select:()=>({eq:()=>({single:async()=>({data:{content}})})})})});
  rpc.mockResolvedValueOnce({data:{id:guid,token,kind:"copy",document_type:"dedication",
    order:{id:guid,origin:"MANUAL",order_number:123,status:"ENTREGADO",notes:"privado",items:[{product_name:"Hamburguesa"}]}}});
  const res=await POST(req({action:"claim",protocol:3}));
  const {job}=await res.json();
  expect(job.format).toBe("internal-v3");
  expect(JSON.stringify(job)).toContain("¡Disfrútalo!");
  expect(JSON.stringify(job)).not.toMatch(/COPIA|privado|Hamburguesa/);
});
