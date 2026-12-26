import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { enqueueKitchenPrint, kitchenPrintStatus } from "./print-actions";
const {getUser,profile,rpc,admin}=vi.hoisted(()=>({getUser:vi.fn(),profile:vi.fn(),rpc:vi.fn(),admin:vi.fn()}));
vi.mock("@/lib/supabase/server",()=>({createClient:async()=>({
  auth:{getUser},from:()=>({select:()=>({eq:()=>({maybeSingle:profile})})}),
})}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:admin}));
const id="11111111-1111-4111-8111-111111111111",request="22222222-2222-4222-8222-222222222222";
const payload={orderId:id,requestId:request,copyOf:null};
beforeEach(()=>{
  vi.stubEnv("TETSU_PRINT_TOKEN_SHA256","a".repeat(64));
  vi.stubEnv("VERCEL_ENV","");
  getUser.mockReset().mockResolvedValue({data:{user:{id}},error:null});
  profile.mockReset().mockResolvedValue({data:{roles:{name:"OPERADOR"}},error:null});
  admin.mockReset().mockReturnValue({rpc});
  rpc.mockReset().mockResolvedValue({data:{id,status:"queued"},error:null});
});
afterEach(()=>vi.unstubAllEnvs());
describe("Comandas desde el panel",()=>{
  it("no escribe ni mantiene la cola real desde desarrollo o Preview",async()=>{
    for (const env of ["development","preview"]) {
      vi.stubEnv("NODE_ENV",env==="development"?"development":"production");
      vi.stubEnv("VERCEL_ENV",env==="preview"?"preview":"");
      expect((await enqueueKitchenPrint(payload)).error).toBeTruthy();
      expect((await kitchenPrintStatus(id)).error).toBeTruthy();
      expect(admin).not.toHaveBeenCalled();
    }
  });
  it("rechaza usuario sin sesión",async()=>{
    getUser.mockResolvedValue({data:{user:null},error:null});
    expect((await enqueueKitchenPrint(payload)).error).toBeTruthy();
    expect((await kitchenPrintStatus(id)).error).toBeTruthy();
    expect(admin).not.toHaveBeenCalled();
  });
  it("rechaza perfiles de repartidor y roles futuros no autorizados",async()=>{
    profile.mockResolvedValue({data:{roles:{name:"DRIVER"}},error:null});
    expect((await enqueueKitchenPrint(payload)).error).toBeTruthy();
    expect(admin).not.toHaveBeenCalled();
  });
  it("no permite falsificar el actor ni agregar archivos",async()=>{
    expect((await enqueueKitchenPrint({...payload,actor:"fake",image:"abc"})).error).toBeTruthy();
    expect(admin).not.toHaveBeenCalled();
  });
  it("envía únicamente identificadores comprobados y el actor de la sesión",async()=>{
    expect((await enqueueKitchenPrint(payload)).job?.status).toBe("queued");
    expect(rpc).toHaveBeenCalledWith("print_enqueue_document",{p_order:id,p_request:request,p_actor:id,p_copy:false,p_expected:null,p_document:"customer"});
  });
  it("separa la comanda interna y valida el tipo antes de acceder al backend",async()=>{
    expect((await enqueueKitchenPrint({...payload,document:"internal"})).job?.status).toBe("queued");
    expect(rpc).toHaveBeenCalledWith("print_enqueue_document",{p_order:id,p_request:request,p_actor:id,p_copy:false,p_expected:null,p_document:"internal"});
    expect((await enqueueKitchenPrint({...payload,document:"otro"})).error).toBeTruthy();
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("consulta solo el estado del documento solicitado",async()=>{
    const eq=vi.fn();
    const builder={select:vi.fn(),eq,order:vi.fn(),limit:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:{id,status:"sent"},error:null})};
    builder.select.mockReturnValue(builder);eq.mockReturnValue(builder);builder.order.mockReturnValue(builder);builder.limit.mockReturnValue(builder);
    admin.mockReturnValue({rpc,from:vi.fn().mockReturnValue(builder)});
    expect((await kitchenPrintStatus(id,"internal")).job?.status).toBe("sent");
    expect(eq.mock.calls).toEqual([["order_id",id],["document_type","internal"]]);
    expect((await kitchenPrintStatus(id,"bad")).error).toBeTruthy();
  });
  it("requiere vinculación antes de aceptar comandas manuales",async()=>{
    vi.stubEnv("TETSU_PRINT_TOKEN_SHA256","");
    expect((await enqueueKitchenPrint(payload)).error).toBeTruthy();
    expect(admin).not.toHaveBeenCalled();
  });
});
