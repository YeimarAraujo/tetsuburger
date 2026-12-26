import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
const {getUser,profile,localFetch}=vi.hoisted(()=>({getUser:vi.fn(),profile:vi.fn(),localFetch:vi.fn()}));
vi.mock("@/lib/supabase/server",()=>({createClient:async()=>({
  auth:{getUser},from:()=>({select:()=>({eq:()=>({maybeSingle:profile})})}),
})}));
const input={jobId:"11111111-1111-4111-8111-111111111111",number:12,created:"2026-12-24T12:00:00Z",items:[{name:"Combo",quantity:1,price:20000}]};
const request=(body:unknown=input,origin="http://127.0.0.1:3000")=>new Request("http://127.0.0.1:3000/api/tetsu-print/practice",{
  method:"POST",headers:{host:"127.0.0.1:3000",origin,"content-type":"application/json"},body:JSON.stringify(body),
});
const valid=()=>new Response(JSON.stringify({id:"a".repeat(32),created:true,job:{status:"pending"}}),{status:201});
const health=(practice=true)=>new Response(JSON.stringify({practice,demo:false}),{status:200});
beforeEach(()=>{
  vi.stubEnv("NODE_ENV","development");vi.stubEnv("VERCEL","");vi.stubEnv("TETSU_PRINT_PRACTICE_TOKEN","x".repeat(43));
  getUser.mockReset().mockResolvedValue({data:{user:{id:"user-"+Math.random()}},error:null});
  profile.mockReset().mockResolvedValue({data:{roles:{name:"ADMIN"}},error:null});
  localFetch.mockReset();
  localFetch.mockImplementation((url:string)=>Promise.resolve(url.endsWith("/health")?health():valid()));
  vi.stubGlobal("fetch",localFetch);
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe("Ensayo físico aislado",()=>{
  it("rechaza producción antes de autenticarse o tocar la impresora",async()=>{
    vi.stubEnv("NODE_ENV","production");
    expect((await POST(request())).status).toBe(404);
    expect(getUser).not.toHaveBeenCalled();
    expect(localFetch).not.toHaveBeenCalled();
  });
  it("rechaza origen remoto, credencial ausente, y datos personales no permitidos",async()=>{
    expect((await POST(request(input,"https://example.com"))).status).toBe(403);
    expect((await POST(request({...input,customer_phone:"3000000000"}))).status).toBe(400);
    vi.stubEnv("TETSU_PRINT_PRACTICE_TOKEN","");
    expect((await POST(request())).status).toBe(503);
    expect(localFetch).not.toHaveBeenCalled();
  });
  it("rechaza sesión ausente y roles no autorizados",async()=>{
    getUser.mockResolvedValueOnce({data:{user:null}});
    expect((await POST(request())).status).toBe(401);
    profile.mockResolvedValueOnce({data:{roles:{name:"DRIVER"}}});
    expect((await POST(request())).status).toBe(403);
    expect(localFetch).not.toHaveBeenCalled();
  });
  it("no envía trabajos si el agente no está en perfil de ensayo",async()=>{
    localFetch.mockResolvedValueOnce(health(false));
    expect((await POST(request())).status).toBe(503);
    expect(localFetch).toHaveBeenCalledTimes(1);
  });
  it("envía una copia marcada, con identificador estable y sin credenciales en la respuesta",async()=>{
    const res=await POST(request());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({id:"a".repeat(32),created:true,status:"pending"});
    const [url,options]=localFetch.mock.calls[1];
    expect(url).toBe("http://127.0.0.1:47652/practice-jobs");
    expect(options.redirect).toBe("error");
    const payload=JSON.parse(options.body);
    expect(payload.external_id).toBe("practice:"+input.jobId);
    expect(payload.format).toBe("customer-v2");
    expect(payload.lines[0].text).toBe("PRUEBA · NO PREPARAR");
    expect(payload.lines.at(-1).text).toBe("SOLO ENSAYO · NO COBRAR");
    expect(payload.lines.some((l:{text:string})=>l.text==="Escanea para ver el menú")).toBe(true);
    expect(payload.lines.some((l:{text:string})=>l.text.startsWith("COBRAR "))).toBe(false);
    expect((await POST(request())).status).toBe(200);
    expect(JSON.parse(localFetch.mock.calls[3][1].body)).toEqual(payload);
  });
  it("permite un ensayo local desde vista real sin transmitir cliente ni ID real",async()=>{
    const {jobId: _unused,...normal}=input;
    expect((await POST(request(normal))).status).toBe(200);
    expect((await POST(request(normal))).status).toBe(200);
    const first=JSON.parse(localFetch.mock.calls[1][1].body);
    const second=JSON.parse(localFetch.mock.calls[3][1].body);
    expect(first).toEqual(second);
    expect(first.external_id).toMatch(/^practice:/);
    expect(first.lines.some((l:{text:string})=>l.text==="Cliente de prueba")).toBe(true);
  });
  it("distingue el ensayo interno del cliente y preserva las advertencias",async()=>{
    expect((await POST(request({...input,document:"internal"}))).status).toBe(200);
    const first=JSON.parse(localFetch.mock.calls[1][1].body);
    expect(first.external_id).toBe("practice-internal:"+input.jobId);
    expect(first.format).toBe("internal-v3");
    expect(first.lines[0].text).toBe("PRUEBA · NO PREPARAR");
    expect(first.lines.at(-1).text).toBe("SOLO ENSAYO · NO COBRAR");
    expect(first.lines.some((l:{text:string})=>l.text.includes("Comanda interna"))).toBe(true);
    expect(first.lines.some((l:{text:string})=>l.text==="Escanea para ver el menú")).toBe(false);
    expect((await POST(request({...input,document:"customer"}))).status).toBe(200);
    expect(JSON.parse(localFetch.mock.calls[3][1].body).external_id).toBe("practice:"+input.jobId);
    expect((await POST(request({...input,document:"unknown"}))).status).toBe(400);
  });
  it("informa conflicto sin reenviar automáticamente",async()=>{
    localFetch.mockResolvedValueOnce(health()).mockResolvedValueOnce(new Response("{}",{status:409}));
    expect((await POST(request())).status).toBe(409);
    expect(localFetch).toHaveBeenCalledTimes(2);
  });
});
