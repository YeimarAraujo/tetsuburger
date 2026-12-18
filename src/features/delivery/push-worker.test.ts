import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { processDeliveryPushBatch } from "./delivery-push";

const mocks = vi.hoisted(()=>({db:vi.fn(),send:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:mocks.db}));
vi.mock("web-push",()=>({sendNotification:mocks.send,WebPushError:class extends Error{}}));

afterEach(()=>{vi.unstubAllEnvs();vi.clearAllMocks()});

function setup(lab=false) {
  vi.stubEnv("DELIVERY_VAPID_PRIVATE_KEY","test");
  vi.stubEnv("NEXT_PUBLIC_DELIVERY_VAPID_KEY","test");
  vi.stubEnv("DELIVERY_VAPID_SUBJECT","https://example.com");
  const row={id:randomUUID(),kind:"ASSIGNED",device_id:randomUUID(),courier_id:randomUUID(),
    assignment_id:lab?null:randomUUID(),lab_id:lab?randomUUID():null,provider:"PWA",attempts:1,created_at:new Date().toISOString(),assignment_version:2};
  const assignment={status:"ASSIGNED",courier_id:row.courier_id,version:2,accepted_at:null as string|null};
  const fixture:Record<string,unknown>={
    delivery_devices:{token:"web:"+JSON.stringify({endpoint:"https://web.push.apple.com/test",keys:{auth:"a".repeat(22),p256dh:"b".repeat(87)}})},
    couriers:{id:row.courier_id,available:true},
    delivery_assignments:assignment,
    dispatch_labs:{code:"123456",expires_at:new Date(Date.now()+60000).toISOString(),state:{drivers:{[row.courier_id]:{notice:row.id,device:row.device_id}},jobs:[]}},
  };
  const update=vi.fn();
  const from=vi.fn((table:string)=>{
    const chain={select:()=>chain,eq:()=>chain,is:()=>chain,not:()=>chain,update:(value:unknown)=>{update(value);return chain;},maybeSingle:()=>({data:fixture[table]})};
    return chain;
  });
  const rpc=vi.fn(async()=>({data:[row]}));
  mocks.db.mockReturnValue({from,rpc});
  return {update,rpc,row,assignment,from};
}

it("usa la misma cola y proveedor para el ensayo sin consultar pedidos",async()=>{
  const {row,rpc,from,update}=setup(true);
  await processDeliveryPushBatch(row.id);
  expect(rpc).toHaveBeenCalledWith("claim_dispatch_events",{p_notice:row.id});
  expect(from).not.toHaveBeenCalledWith("delivery_assignments");
  expect(JSON.parse(mocks.send.mock.calls[0][1])).toMatchObject({lab:"123456",id:row.id});
  expect(update).toHaveBeenCalledWith(expect.objectContaining({result:"sent"}));
});
it("envía el identificador correcto de la asignación real",async()=>{
  const {row}=setup();
  await processDeliveryPushBatch();
  const message=JSON.parse(mocks.send.mock.calls[0][1]);
  expect(message.id).toBe(row.assignment_id);
  expect(message.lab).toBeUndefined();
});
it.each(["aceptado","reasignado"])("descarta el aviso de un pedido %s",async kind=>{
  const {assignment,update}=setup();
  if(kind==="aceptado")assignment.accepted_at=new Date().toISOString();
  else assignment.courier_id=randomUUID();
  await processDeliveryPushBatch();
  expect(mocks.send).not.toHaveBeenCalled();
  expect(update).toHaveBeenCalledWith(expect.objectContaining({result:"expired"}));
});
it.each([1,5])("limita reintentos ante fallo de red, intento %s",async attempts=>{
  const {row,update}=setup();
  row.attempts=attempts;
  mocks.send.mockRejectedValueOnce(Error("offline"));
  await processDeliveryPushBatch();
  expect(update).toHaveBeenCalledWith(expect.objectContaining({result:attempts===5?"attempts_exhausted":"retry"}));
});
