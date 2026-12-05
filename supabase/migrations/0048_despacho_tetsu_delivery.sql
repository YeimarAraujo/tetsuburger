begin;

insert into public.settings (key, value, is_public) values
  ('delivery_module_enabled', 'false', false),
  ('delivery_driver_app_enabled', 'false', false),
  ('delivery_live_tracking_enabled', 'false', false),
  ('delivery_external_manual_enabled', 'true', false),
  ('delivery_settlements_enabled', 'true', false),
  ('delivery_customer_tracking_enabled', 'false', false)
on conflict (key) do nothing;

alter table public.couriers
  add column auth_user_id uuid unique references auth.users(id) on delete set null,
  add column available boolean not null default false;
alter table public.orders
  add column delivery_offer_open boolean not null default false;

create function public.reset_delivery_availability() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not new.active or new.auth_user_id is distinct from old.auth_user_id then new.available := false; end if;
  return new;
end;
$$;
create trigger reset_delivery_availability before update of active, auth_user_id on public.couriers
  for each row execute function public.reset_delivery_availability();

create table public.delivery_assignments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  courier_id uuid references public.couriers(id),
  status text not null check (status in ('OFFERED','ASSIGNED','COMPLETED','CANCELLED')),
  mode text not null check (mode in ('INTERNAL_POOL','INTERNAL_DIRECT','EXTERNAL_MANUAL')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index delivery_one_active_assignment
  on public.delivery_assignments(order_id) where status in ('OFFERED','ASSIGNED');
create index delivery_assignments_driver on public.delivery_assignments(courier_id, status, updated_at desc);
alter table public.delivery_assignments enable row level security;
create policy staff_read_delivery_assignments on public.delivery_assignments
  for select to authenticated using (public.is_staff());
revoke all on public.delivery_assignments from public, anon, authenticated;
grant select on public.delivery_assignments to authenticated, service_role;

create table public.delivery_assignment_events (
  id bigint generated always as identity primary key,
  assignment_id uuid not null references public.delivery_assignments(id) on delete cascade,
  status text not null,
  version integer not null,
  courier_id uuid references public.couriers(id),
  created_at timestamptz not null default now()
);
alter table public.delivery_assignment_events enable row level security;
create policy staff_read_delivery_assignment_events on public.delivery_assignment_events
  for select to authenticated using (public.is_staff());
revoke all on public.delivery_assignment_events from public, anon, authenticated;
grant select on public.delivery_assignment_events to authenticated, service_role;

create function public.log_delivery_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.delivery_assignment_events(assignment_id,status,version,courier_id)
    values (new.id,new.status,new.version,new.courier_id);
  return new;
end;
$$;
create trigger log_delivery_assignment after insert or update on public.delivery_assignments
  for each row execute function public.log_delivery_assignment();

create function public.delivery_dispatch_enabled() returns boolean
language sql stable set search_path = '' as $$
  select count(*) = 2 from public.settings
  where key in ('delivery_module_enabled','delivery_driver_app_enabled') and value::text = 'true';
$$;

create function public.sync_delivery_offer() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status <> 'LISTO' or new.delivery_type <> 'DOMICILIO'
      or new.courier_id is not null or new.courier_external or new.delivery_fee_pending
      or (new.free_delivery and new.delivery_subsidy is null) then
    new.delivery_offer_open := false;
  end if;
  return new;
end;
$$;
create trigger zzz_delivery_offer before update on public.orders
  for each row when (old.delivery_offer_open or new.delivery_offer_open)
  execute function public.sync_delivery_offer();

create function public.sync_delivery_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  current_job public.delivery_assignments%rowtype;
  next_mode text := case when new.courier_external then 'EXTERNAL_MANUAL' else 'INTERNAL_DIRECT' end;
begin
  if tg_op = 'UPDATE' and old.status = 'ENTREGADO' and new.status <> 'ENTREGADO' then
    update public.delivery_assignments set status = 'CANCELLED', updated_at = now(), version = version + 1
      where order_id = new.id and status = 'COMPLETED';
  end if;
  select * into current_job from public.delivery_assignments
    where order_id = new.id and status in ('OFFERED','ASSIGNED');

  if new.status = 'ENTREGADO' and current_job.status = 'ASSIGNED' then
    update public.delivery_assignments set status = 'COMPLETED', updated_at = now(), version = version + 1
      where id = current_job.id;
    return new;
  end if;

  if new.status not in ('CANCELADO','ENTREGADO') and new.delivery_type = 'DOMICILIO' then
    if current_job.status = 'OFFERED' and new.delivery_offer_open then
      if (old.delivery_fee, old.delivery_subsidy) is distinct from (new.delivery_fee, new.delivery_subsidy) then
        update public.delivery_assignments set updated_at = now(), version = version + 1 where id = current_job.id;
      end if;
      return new;
    end if;
    if current_job.status = 'ASSIGNED' and current_job.courier_id is not distinct from new.courier_id
        and (current_job.mode = 'EXTERNAL_MANUAL') = new.courier_external then
      if old.courier_rate is distinct from new.courier_rate then
        update public.delivery_assignments set updated_at = now(), version = version + 1 where id = current_job.id;
      end if;
      return new;
    end if;
  end if;

  if current_job.id is not null then
    update public.delivery_assignments set status = 'CANCELLED', updated_at = now(), version = version + 1
      where id = current_job.id;
  end if;
  if new.status in ('ENTREGADO','CANCELADO') or new.delivery_type <> 'DOMICILIO' then return new; end if;
  if new.delivery_offer_open then
    insert into public.delivery_assignments(order_id,status,mode) values (new.id,'OFFERED','INTERNAL_POOL');
  elsif new.courier_id is not null or new.courier_external then
    insert into public.delivery_assignments(order_id,courier_id,status,mode)
      values (new.id,new.courier_id,'ASSIGNED',next_mode);
  end if;
  return new;
end;
$$;
create trigger sync_delivery_assignment after insert or update on public.orders
  for each row execute function public.sync_delivery_assignment();

insert into public.delivery_assignments(order_id,courier_id,status,mode)
  select id,courier_id,'ASSIGNED',case when courier_external then 'EXTERNAL_MANUAL' else 'INTERNAL_DIRECT' end
  from public.orders where delivery_type = 'DOMICILIO' and status not in ('ENTREGADO','CANCELADO')
    and (courier_external or courier_id is not null);

create function public.publish_delivery_offer(p_order uuid, p_open boolean) returns void
language plpgsql set search_path = '' as $$
begin
  if p_open and not public.delivery_dispatch_enabled() then raise exception 'DELIVERY_UNAVAILABLE'; end if;
  update public.orders set delivery_offer_open = p_open where id = p_order and status = 'LISTO'
    and delivery_type = 'DOMICILIO' and courier_id is null and not courier_external
    and not delivery_fee_pending and (not free_delivery or delivery_subsidy is not null);
  if not found then raise exception 'DELIVERY_UNAVAILABLE'; end if;
end;
$$;

create function public.driver_change_delivery(p_assignment uuid, p_actor uuid, p_version integer, p_complete boolean)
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
    if pedido.payment_method is distinct from 'TRANSFERENCIA' then raise exception 'CASH_REQUIRES_STAFF'; end if;
    perform public.record_courier_delivery(pedido.id, driver.id, 0, 0, pedido.courier_rate, null);
    return;
  end if;

  if job.status = 'ASSIGNED' and job.courier_id = driver.id then return; end if;
  if job.status = 'ASSIGNED' then raise exception 'DELIVERY_ALREADY_ASSIGNED'; end if;
  if not public.delivery_dispatch_enabled() or not driver.available or job.status <> 'OFFERED'
    or not pedido.delivery_offer_open or p_version is distinct from job.version
    or exists (select 1 from public.delivery_assignments where courier_id = driver.id and status = 'ASSIGNED') then
    raise exception 'DELIVERY_UNAVAILABLE';
  end if;
  update public.delivery_assignments set status = 'ASSIGNED', courier_id = driver.id,
    version = version + 1, updated_at = now() where id = job.id;
  perform public.assign_courier(pedido.id, driver.id, false, null);
end;
$$;

revoke all on function public.delivery_dispatch_enabled(), public.sync_delivery_offer(), public.sync_delivery_assignment(),
  public.reset_delivery_availability(), public.log_delivery_assignment(),
  public.publish_delivery_offer(uuid,boolean), public.driver_change_delivery(uuid,uuid,integer,boolean) from public, anon, authenticated;
grant execute on function public.delivery_dispatch_enabled(), public.publish_delivery_offer(uuid,boolean),
  public.driver_change_delivery(uuid,uuid,integer,boolean) to service_role;
-- Las mutaciones de orders del personal pasan por el cliente privilegiado.
grant insert, update on public.delivery_assignments to service_role;
notify pgrst, 'reload schema';
commit;
