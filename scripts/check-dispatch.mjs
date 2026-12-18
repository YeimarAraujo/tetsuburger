// Use --installed after 0062. No writes to business tables.
import { readFileSync } from "node:fs";
const sql = readFileSync("supabase/migrations/0062_dispatch_live.sql", "utf8");
const mocks = [
  "orders",
  "profiles",
  "couriers",
  "delivery_assignments",
  "settings",
  "delivery_assignment_events",
  "delivery_signals",
]
  .map(
    (t) =>
      "create temp table " + t + " as select * from public." + t + " limit 0;",
  )
  .join("\n");
const functions = [
  ...sql.matchAll(
    /create (?:or replace )?function public\.(?:record_delivery_location|driver_change_delivery|dispatch_order_phase|log_delivery_assignment|signal_delivery)\([\s\S]*?\$\$;/g,
  ),
]
  .map((m) => m[0])
  .join("\n")
  .replace("public.delivery_dispatch_enabled()", "true")
  .replace(
    /perform public.assign_courier.*?;/,
    "update pg_temp.orders set courier_id=driver.id where id=pedido.id;",
  )
  .replace(
    /perform public.record_courier_delivery.*?;/,
    "raise exception 'No settlement in tests';",
  )
  .replaceAll("public.", "pg_temp.");
if (functions.split("create ").length !== 6) throw Error("Check fixtures");
console.log(
  process.argv.includes("--installed") ? "begin;" : sql.slice(0, sql.indexOf("notify pgrst")),
  mocks,
  `
create temp table delivery_latest_locations(like public.delivery_latest_locations including defaults including indexes);
create unique index on delivery_signals(user_id);
`,
  functions,
  `
create trigger log after insert or update on delivery_assignments for each row execute function pg_temp.log_delivery_assignment();
create trigger phase after update on orders for each row execute function pg_temp.dispatch_order_phase();
insert into settings(key,value) values ('delivery_module_enabled','true'),('delivery_live_tracking_enabled','true');
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); j uuid:=gen_random_uuid(); r text;
begin
insert into couriers(id,auth_user_id,available,active) values(a,a,true,true),(b,b,true,true);
insert into orders(id,status,delivery_type,courier_external,delivery_offer_open) values(o,'LISTO','DOMICILIO',false,true);
insert into delivery_assignments(id,status,version,order_id,mode) values(j,'OFFERED',1,o,'INTERNAL_POOL');
if (select count(*) from delivery_signals)<>2 then raise exception 'pool';end if;
perform pg_temp.driver_change_delivery(j,a,1,false);
perform pg_temp.driver_change_delivery(j,a,2,false);
begin
perform pg_temp.driver_change_delivery(j,b,2,false);
raise exception 'conflict';
exception when others then if sqlerrm<>'DELIVERY_ALREADY_ASSIGNED' then raise;end if;end;
update orders set status='EN_CAMINO';
for i in 0..2 loop
r:=pg_temp.record_delivery_location(j,a,2,10.4+i*0.00004,-73.2,5,10,4,now()-(2-i)*interval '1 second');
if r<>'RECORDED' then raise exception 'fix %',r;end if;
end loop;
if pg_temp.record_delivery_location(j,a,2,10.4,-73.2,5,10,4,now()-interval '1 second')<>'LOCATION_IGNORED' then raise exception 'old';end if;
if pg_temp.record_delivery_location(j,a,2,11,-73.2,5,10,4,now()+interval '1 second')<>'LOCATION_IGNORED' then raise exception 'jump';end if;
perform pg_temp.driver_change_delivery(j,a,2,true);
if exists(select from delivery_latest_locations) or not exists(select from delivery_assignments where handed_at is not null and departed_at is not null and accepted_at is not null) then raise exception 'handoff';end if;
update delivery_assignments set status='CANCELLED',version=3;
if pg_temp.record_delivery_location(j,a,2,10.4,-73.2,5,10,4,now())<>'STALE_ASSIGNMENT' then raise exception 'cancel';end if;
update orders set driver_handoff_at=null,status='LISTO',courier_id=b;
j:=gen_random_uuid();
insert into delivery_assignments(id,status,version,order_id,mode,courier_id) values(j,'ASSIGNED',1,o,'INTERNAL_DIRECT',b);
update delivery_assignments set received_at=now() where id=j;
perform pg_temp.driver_change_delivery(j,b,1,false);
perform pg_temp.driver_change_delivery(j,b,1,false);
if (select count(*) from delivery_assignment_events where assignment_id=j and status='ACCEPTED')<>1 then raise exception 'duplicate';end if;
if pg_temp.record_delivery_location(j,a,1,10.4,-73.2,5,10,4,now())<>'STALE_ASSIGNMENT' then raise exception 'former driver';end if;
if pg_temp.record_delivery_location(null,a,null,10.4,-73.2,5,10,0,now())<>'RECORDED' then raise exception 'idle';end if;
update couriers set available=false where id=a;
if pg_temp.record_delivery_location(null,a,null,10.4,-73.2,5,10,0,now())<>'STALE_ASSIGNMENT' then raise exception 'shift';end if;
if pg_temp.record_delivery_location(j,b,1,10.4,-73.2,90,10,4,now())<>'STALE_LOCATION' then raise exception 'accuracy';end if;
delete from delivery_signals;
insert into delivery_assignments(id,status,version,order_id,mode) values(gen_random_uuid(),'ASSIGNED',1,gen_random_uuid(),'EXTERNAL_MANUAL');
if exists(select from delivery_signals) then raise exception 'external';end if;
end $$;
rollback;
`,
);
