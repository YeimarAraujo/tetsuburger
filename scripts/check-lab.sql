begin;
do $$
declare s uuid; a uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); k text;
begin
select n::text into k from generate_series(100000,999999) n where not exists(select from public.dispatch_labs where code=n::text) limit 1;
insert into public.dispatch_labs(owner_id,code) values(a,k) returning id into s;
update public.dispatch_labs set version=1,state=jsonb_set(state,'{drivers}',jsonb_build_object(d,jsonb_build_object('uid',d))) where id=s and version=0;
if (select count(*) from public.dispatch_lab_signals where lab=s)<>2 then raise exception 'participants';end if;
update public.dispatch_labs set version=2 where id=s and version=0;
if found then raise exception 'stale';end if;
if not public.save_lab_position(s,d,'{"accuracy":5}',now()) or public.save_lab_position(s,d,'{}',now()-interval '1 second') or public.save_lab_position(s,a,'{}',now()) then raise exception 'gps';end if;
update public.dispatch_labs set expires_at=now()-interval '1 second' where id=s;
if public.save_lab_position(s,d,'{}',now()) then raise exception 'expired';end if;
delete from public.dispatch_labs where id=s;
if exists(select from public.dispatch_lab_positions where lab=s) or exists(select from public.dispatch_lab_signals where lab=s) then raise exception 'cascade';end if;
if has_table_privilege('anon','public.dispatch_labs','SELECT') or has_table_privilege('authenticated','public.dispatch_lab_positions','SELECT') then raise exception 'rls';end if;
end $$;
rollback;
