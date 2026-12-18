-- Isolated queue test. No HTTP requests or business data changes.
begin;
do $$
declare
 d public.delivery_devices%rowtype;
 lid uuid;
 n uuid:=gen_random_uuid();
 b record;
begin
 select * into strict d from public.delivery_devices limit 1;
 insert into public.dispatch_labs(owner_id,code) values(gen_random_uuid(),lpad(floor(random()*1000000)::text,6,'0')) returning id into lid;
 update public.dispatch_labs set state=jsonb_build_object('drivers',jsonb_build_object(d.courier_id::text,
 jsonb_build_object('device',d.id,'uid',gen_random_uuid(),'notice',n,'queuedNotice',n)),'jobs','[]'::jsonb) where id=lid;
 update public.dispatch_labs set version=version+1,state=state where id=lid;
 select * into strict b from public.claim_dispatch_events(n);
 if b.lab_id<>lid or b.assignment_id is not null or b.attempts<>1 or b.provider is null then raise exception 'Wrong scope'; end if;
 if exists(select from public.claim_dispatch_events(n)) then raise exception 'Double claim'; end if;
 update public.delivery_notification_outbox set available_at=now(),result='retry' where id=n;
 select * into strict b from public.claim_dispatch_events(n);
 if b.attempts<>2 then raise exception 'Retry unavailable';end if;
 delete from public.dispatch_labs where id=lid;
 if exists(select from public.delivery_notification_outbox where id=n) then raise exception 'Cleanup failed'; end if;
end $$;
rollback;
