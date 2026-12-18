begin;
alter table public.delivery_assignments
 add column received_at timestamptz,
 add column accepted_at timestamptz,
 add column departed_at timestamptz,
 add column handed_at timestamptz;
alter table public.couriers add column last_seen_at timestamptz;
-- A private invalidation token. No address, order or credentials in driver channels.
create table public.delivery_signals(
 user_id uuid primary key references auth.users(id) on delete cascade,
 revision uuid not null default gen_random_uuid()
);
alter table public.delivery_signals enable row level security;
revoke all on public.delivery_signals from anon,public,authenticated;
grant select on public.delivery_signals to authenticated;
create policy driver_self on public.delivery_signals for select to authenticated using(user_id=auth.uid());
alter publication supabase_realtime add table public.delivery_signals,public.delivery_assignments;

create function public.signal_delivery(p_driver uuid,p_pool boolean) returns void
language sql security definer set search_path='' as $$
 insert into public.delivery_signals(user_id)
 select auth_user_id from public.couriers where auth_user_id is not null and
 (id=p_driver or (p_pool and available and active)) order by auth_user_id
 on conflict(user_id) do update set revision=gen_random_uuid();
$$;

create or replace function public.log_delivery_assignment() returns trigger
language plpgsql security definer set search_path='' as $$
declare state text:=new.status;
begin
 if tg_op='UPDATE' and old.status=new.status and old.version=new.version then
   state:=case when new.handed_at is distinct from old.handed_at then 'HANDOFF'
     when new.departed_at is distinct from old.departed_at then 'DEPARTED'
     when new.accepted_at is distinct from old.accepted_at then 'ACCEPTED'
     when new.received_at is distinct from old.received_at then 'RECEIVED' end;
   if state is null then return new; end if;
 end if;
 insert into public.delivery_assignment_events(assignment_id,status,version,courier_id)
 values(new.id,state,new.version,new.courier_id);
 if new.mode<>'EXTERNAL_MANUAL' and state<>'RECEIVED' then
   perform public.signal_delivery(new.courier_id,new.status='OFFERED' or (tg_op='UPDATE' and old.status='OFFERED'));
 end if;
 return new;
end $$;

create function public.dispatch_order_phase() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.delivery_type<>'DOMICILIO' or new.courier_external or new.courier_id is null then return new; end if;
 if new.status='EN_CAMINO' and new.driver_handoff_at is null then
   update public.delivery_assignments set departed_at=now()
   where order_id=new.id and status='ASSIGNED' and departed_at is null;
 elsif new.status='ENTREGADO' or new.driver_handoff_at is not null then
   update public.delivery_assignments set handed_at=coalesce(new.driver_handoff_at,new.delivered_at,now())
   where order_id=new.id and status in ('ASSIGNED','COMPLETED') and handed_at is null;
   delete from public.delivery_latest_locations l using public.delivery_assignments a where l.assignment_id=a.id and a.order_id=new.id;
 elsif new.status='LISTO' and old.status is distinct from new.status then
   update public.delivery_assignments set departed_at=null where order_id=new.id and status='ASSIGNED' and departed_at is not null;
   perform public.signal_delivery(new.courier_id,false);
 end if;
 return new;
end $$;
create trigger zzzz_dispatch_order after update of courier_id,status,driver_handoff_at on public.orders
for each row execute function public.dispatch_order_phase();

-- One current fix per courier. No trajectory table.
alter table public.delivery_latest_locations drop constraint delivery_latest_locations_pkey,
 alter column assignment_id drop not null,alter column assignment_version drop not null,
 add primary key(courier_id),add unique(assignment_id);
create function public.end_driver_shift() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not new.active or not new.available or new.auth_user_id is distinct from old.auth_user_id then
   delete from public.delivery_latest_locations where courier_id=new.id;
 end if;
 perform public.signal_delivery(new.id,false);
 if old.auth_user_id is distinct from new.auth_user_id then delete from public.delivery_signals where user_id=old.auth_user_id; end if;
 return new;
end $$;
create trigger driver_shift_end after update of available,active,auth_user_id on public.couriers
for each row execute function public.end_driver_shift();
revoke execute on function public.signal_delivery(uuid,boolean),public.dispatch_order_phase(),public.end_driver_shift() from public,anon,authenticated;

create or replace function public.record_delivery_location(
 p_id uuid,p_courier_id uuid,p_version integer,p_latitude double precision,p_longitude double precision,
 p_accuracy double precision,p_heading double precision,p_speed double precision,p_captured_at timestamptz
) returns text language plpgsql security definer set search_path='' as $$
declare prior public.delivery_latest_locations%rowtype; elapsed float; meters float; interval_s float;
begin
 if (select count(*) from public.settings where key in ('delivery_module_enabled','delivery_live_tracking_enabled') and value='true'::jsonb)<>2 then return 'TRACKING_DISABLED';end if;
 if p_captured_at is null or p_captured_at not between now()-interval '45 seconds' and now()+interval '5 seconds'
 or p_accuracy not between 0 and 65 or p_speed>65 then return 'STALE_LOCATION';end if;
 if p_id is not null and not exists(select from public.delivery_assignments a join public.orders o on a.order_id=o.id
   where a.id=p_id and a.courier_id=p_courier_id and a.status='ASSIGNED' and a.version=p_version
   and a.mode<>'EXTERNAL_MANUAL' and o.driver_handoff_at is null and o.courier_id=a.courier_id
   and o.status not in ('ENTREGADO','CANCELADO') for share of a) then return 'STALE_ASSIGNMENT';end if;
 if not exists(select from public.couriers where id=p_courier_id and active and available and auth_user_id is not null for share) then return 'STALE_ASSIGNMENT';end if;
 if p_id is null and exists(select from public.delivery_assignments where courier_id=p_courier_id and status='ASSIGNED' and handed_at is null) then return 'STALE_ASSIGNMENT';end if;
 select * into prior from public.delivery_latest_locations where courier_id=p_courier_id for update;
 if found then
   elapsed:=extract(epoch from p_captured_at-prior.captured_at);
   if elapsed<=0 then return 'LOCATION_IGNORED'; end if;
   meters:=111320*sqrt(power(p_latitude-prior.latitude,2)+power((p_longitude-prior.longitude)*cos(radians(p_latitude)),2));
   if meters>65*elapsed+prior.accuracy+p_accuracy then return 'LOCATION_IGNORED';end if;
   interval_s:=case when p_id is null then 25 when coalesce(p_speed,0)<1 and meters<8 then 12 else 0.75 end;
   if prior.assignment_id is not distinct from p_id and elapsed<interval_s then return 'LOCATION_IGNORED';end if;
 end if;
 insert into public.delivery_latest_locations as l(assignment_id,courier_id,assignment_version,latitude,longitude,accuracy,heading,speed,captured_at)
 values(p_id,p_courier_id,p_version,p_latitude,p_longitude,p_accuracy,p_heading,p_speed,p_captured_at)
 on conflict(courier_id) do update set assignment_id=excluded.assignment_id,assignment_version=excluded.assignment_version,
 latitude=excluded.latitude,longitude=excluded.longitude,accuracy=excluded.accuracy,heading=excluded.heading,speed=excluded.speed,
 captured_at=excluded.captured_at,received_at=now() where l.captured_at<excluded.captured_at;
 if not found then return 'LOCATION_IGNORED';end if;
 return 'RECORDED';
end $$;
grant update(received_at) on public.delivery_assignments to service_role;
grant delete on public.delivery_latest_locations to service_role;

create or replace function public.driver_change_delivery(p_assignment uuid, p_actor uuid, p_version integer, p_complete boolean)
returns void language plpgsql set search_path = '' as $$
declare
  job public.delivery_assignments%rowtype;
  driver public.couriers%rowtype;
  pedido public.orders%rowtype;
begin
  if p_complete then perform pg_advisory_xact_lock(420042); end if;
  select * into job from public.delivery_assignments where id = p_assignment;
  if not found then raise exception 'DELIVERY_UNAVAILABLE'; end if;
  select * into pedido from public.orders where id = job.order_id for update;
  if not found then raise exception 'DELIVERY_UNAVAILABLE'; end if;
  select * into job from public.delivery_assignments where id = p_assignment for update;
  select * into driver from public.couriers where auth_user_id = p_actor and active for update;
  if not found or exists (select 1 from public.profiles where id = p_actor) then
    raise exception 'DRIVER_NOT_PERMITTED';
  end if;

  if p_complete then
    if job.status='ASSIGNED' and job.accepted_at is null then
      update public.delivery_assignments set accepted_at=now(),received_at=coalesce(received_at,now()) where id=job.id;
    end if;
    if job.courier_id is distinct from driver.id or pedido.courier_id is distinct from driver.id then
      raise exception 'DELIVERY_UNAVAILABLE';
    end if;
    if job.status = 'COMPLETED' and pedido.status = 'ENTREGADO' then return; end if;
    if job.status <> 'ASSIGNED' or pedido.status <> 'EN_CAMINO' or p_version is distinct from job.version then
      raise exception 'DELIVERY_UNAVAILABLE';
    end if;
    if pedido.payment_method is distinct from 'TRANSFERENCIA' then
      -- Proof of handoff is separate from cash settlement by staff.
      update public.orders set driver_handoff_at=now() where id=pedido.id and driver_handoff_at is null;
      return;
    end if;
    perform public.record_courier_delivery(pedido.id, driver.id, 0, 0, pedido.courier_rate, null);
    return;
  end if;

  if job.status='ASSIGNED' and job.courier_id=driver.id then
    if p_version is distinct from job.version or pedido.courier_id is distinct from driver.id or job.handed_at is not null then raise exception 'DELIVERY_UNAVAILABLE'; end if;
    if job.accepted_at is null then
      update public.delivery_assignments set received_at=coalesce(received_at,now()),accepted_at=now(),updated_at=now() where id=job.id;
    end if;
    return;
  end if;
  if job.status = 'ASSIGNED' then raise exception 'DELIVERY_ALREADY_ASSIGNED'; end if;
  if not public.delivery_dispatch_enabled() or not driver.available or job.status <> 'OFFERED'
    or not pedido.delivery_offer_open or p_version is distinct from job.version
    or exists (select 1 from public.delivery_assignments d join public.orders o on o.id=d.order_id where d.courier_id=driver.id and d.status='ASSIGNED' and o.driver_handoff_at is null) then
    raise exception 'DELIVERY_UNAVAILABLE';
  end if;
  update public.delivery_assignments set status = 'ASSIGNED', courier_id = driver.id,received_at=now(),accepted_at=now(),
    version = version + 1, updated_at = now() where id = job.id;
  perform public.assign_courier(pedido.id, driver.id, false, null);
end;
$$;


notify pgrst,'reload schema';
commit;
