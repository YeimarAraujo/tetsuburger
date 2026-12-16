begin;
create table public.delivery_pins(
 order_id uuid primary key references public.orders(id) on delete cascade,
 latitude double precision not null check(latitude between -90 and 90),
 longitude double precision not null check(longitude between -180 and 180)
);
alter table public.delivery_pins enable row level security;
revoke all on public.delivery_pins from public,anon,authenticated;
grant select,insert on public.delivery_pins to service_role;

alter table public.orders add column driver_handoff_at timestamptz;
create function public.reset_driver_handoff() returns trigger language plpgsql set search_path='' as $$
begin
 if new.courier_id is distinct from old.courier_id or new.status not in ('EN_CAMINO','ENTREGADO')
 or old.status='ENTREGADO' and new.status<>'ENTREGADO' then
 new.driver_handoff_at:=null;
 end if;
 return new;
end $$;
create trigger reset_driver_handoff before update on public.orders for each row execute function public.reset_driver_handoff();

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

  if job.status = 'ASSIGNED' and job.courier_id = driver.id then return; end if;
  if job.status = 'ASSIGNED' then raise exception 'DELIVERY_ALREADY_ASSIGNED'; end if;
  if not public.delivery_dispatch_enabled() or not driver.available or job.status <> 'OFFERED'
    or not pedido.delivery_offer_open or p_version is distinct from job.version
    or exists (select 1 from public.delivery_assignments d join public.orders o on o.id=d.order_id where d.courier_id=driver.id and d.status='ASSIGNED' and o.driver_handoff_at is null) then
    raise exception 'DELIVERY_UNAVAILABLE';
  end if;
  update public.delivery_assignments set status = 'ASSIGNED', courier_id = driver.id,
    version = version + 1, updated_at = now() where id = job.id;
  perform public.assign_courier(pedido.id, driver.id, false, null);
end;
$$;


notify pgrst,'reload schema';
commit;
