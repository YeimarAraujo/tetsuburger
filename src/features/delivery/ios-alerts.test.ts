import { it, expect, vi, beforeEach } from "vitest";
import { POST as register } from "../../app/api/v1/driver/devices/route";
import { POST as report } from "../../app/api/v1/driver/devices/ios-status/route";
import { appleWebPattern } from "./ios-alerts";

vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:vi.fn()}));
vi.mock("@/lib/supabase/public",()=>({createPublicClient:vi.fn()}));
vi.mock("@/features/delivery/driver-api", async()=>({
  ...await import("./driver-api"),
  requireDriver:async()=>({db,courier:{id:"driver-1"}})
}));
vi.mock("@/features/delivery/ios-alerts",()=>import("./ios-alerts"));
vi.mock("@/features/delivery/web-subscription",()=>import("./web-subscription"));
vi.mock("@/features/delivery/push-config",()=>({pushConfig:()=>({web:true})}));
vi.mock("@/lib/rate-limit",()=>({rateLimit:async()=>({allowed:true})}));

const write=vi.fn(), filter=vi.fn();
let subscribed=false;
const db={from(table:string){
  const chain={
    select:()=>chain,eq:(...args:unknown[])=>{filter(...args);return chain;},
    like:(...args:unknown[])=>{filter(...args);return chain;},in:()=>chain,
    limit:()=>({data:subscribed?[{id:"web-id"}]:[]}),
    data:table==="settings"?[{},{}]:[],
    upsert:(input:unknown)=>{write(input);return chain;},
    single:()=>({data:{id:"registered"}})
  };
  return chain;
}};
function request(body:unknown){
  return new Request("https://example.com/api/v1/driver/devices",{method:"POST",body:JSON.stringify(body)});
}
beforeEach(()=>{vi.clearAllMocks();subscribed=false;});
it.each(["ios","android"])("guarda el canal de %s sin cambiar el token Android",async platform=>{
  const token="a".repeat(40);
  expect((await register(request({platform,token}))).status).toBe(200);
  expect(write).toHaveBeenCalledWith(expect.objectContaining({courier_id:"driver-1",token:platform==="ios"?"ios:"+token:token}));
});
it("rechaza prefijos reservados",async()=>{
  expect((await register(request({platform:"android",token:"ios:"+"a".repeat(40)}))).status).toBe(422);
  expect(write).not.toHaveBeenCalled();
});
it.each([true,false])("prioriza solo una PWA Apple del mismo domiciliario (%s)",async active=>{
  subscribed=active;
  const res=await report(request({mode:"ios-local",realtime:true,courier_id:"other"}));
  expect((await res.json()).data).toEqual({pwa:active,reported:true});
  expect(filter).toHaveBeenCalledWith("courier_id","driver-1");
  expect(filter).toHaveBeenCalledWith("token",appleWebPattern);
  expect(write).toHaveBeenCalledWith(expect.objectContaining({courier_id:"driver-1",mode:"ios-local",pwa_priority:active}));
});
