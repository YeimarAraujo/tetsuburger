import { readFileSync } from "node:fs";
const sql = readFileSync(
  "supabase/migrations/0063_correct_stocktake.sql",
  "utf8",
);
const mock = sql
  .slice(sql.indexOf("create or replace function"), sql.indexOf("revoke all"))
  .replaceAll(
    /public\.(inventory_items|inventory_movements|settings|correct_stocktake)/g,
    "pg_temp.$1",
  )
  .replaceAll("auth.uid()", "'00000000-0000-4000-8000-000000000001'::uuid")
  .replace("public.is_staff()", "true");
console.log(
  "begin;",
  `
create temp table settings as select * from public.settings limit 0;
create temp table inventory_items as select * from public.inventory_items limit 0;
create temp table inventory_movements as select * from public.inventory_movements limit 0;
`,
  mock,
  `
do $$
declare item uuid:=gen_random_uuid(); k text:='stocktake:2026-12-10:opening'; v jsonb; r jsonb;
begin
insert into inventory_items(id,unit,current_stock,updated_at) values(item,'und',14,now());
v:=jsonb_build_object('at','2026-12-10T12:00Z','food',240,'lines',jsonb_build_array(jsonb_build_object('id',item,'category','bakery','cost',10,'unit','und','counted',24,'expected',24)));
insert into settings(key,is_public,value) values(k,false,v),('stocktake:2026-12-10:quick',false,jsonb_set(v||'{"at":"2026-12-10T23:00Z"}',array['lines','0','physical'],'false'));
r:=pg_temp.correct_stocktake(k,item,30,'test');
if (select current_stock from inventory_items)<>14 or (r->>'next')::numeric<>20 then raise exception 'preview';end if;
perform pg_temp.correct_stocktake(k,item,30,'test',r->>'token');
if (select current_stock from inventory_items)<>20 or exists(select from settings where (value->>'food')::numeric<>300) then raise exception 'propagation';end if;
insert into settings(key,is_public,value) values('stocktake:2026-12-11:closing',false,v||'{"at":"2026-12-11T23:00Z"}');
r:=pg_temp.correct_stocktake(k,item,29,'test');
perform pg_temp.correct_stocktake(k,item,29,'test',r->>'token');
if (select current_stock from inventory_items)<>20 or (select count(*) from inventory_movements)<>1 or (select jsonb_array_length(value->'corrections') from settings where key=k)<>2 then raise exception 'stop';end if;
begin
perform pg_temp.correct_stocktake(k,item,28,'test',r->>'token');
raise exception 'stale';
exception when others then if sqlerrm not like 'Los datos cambiaron%' then raise;end if;end;
delete from settings where key like '%:closing';
insert into inventory_movements(inventory_item_id,quantity,reference,movement_type,created_at) values(item,1,'Manual','AJUSTE','2026-12-12');
r:=pg_temp.correct_stocktake(k,item,28,'test');
if r->>'stop' is distinct from 'manual' or (r->>'next')::numeric<>20 then raise exception 'manual';end if;
delete from inventory_movements;
begin
perform pg_temp.correct_stocktake(k,item,0,'test');
raise exception 'negative';
exception when others then if sqlerrm not like 'La existencia actual%' then raise;end if;end;
end $$;
rollback;`,
);
