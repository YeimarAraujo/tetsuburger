begin;

create table public.delivery_devices (
  id uuid primary key default gen_random_uuid(),
  courier_id uuid not null references public.couriers(id) on delete cascade,
  token text not null unique check (length(token) between 20 and 4096),
  updated_at timestamptz not null default now()
);
create index delivery_devices_courier_idx on public.delivery_devices(courier_id);
alter table public.delivery_devices enable row level security;
revoke all on public.delivery_devices from public, anon, authenticated;
grant select, insert, update, delete on public.delivery_devices to service_role;

create table public.delivery_notification_outbox (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.delivery_assignments(id) on delete cascade,
  device_id uuid not null references public.delivery_devices(id) on delete cascade,
  courier_id uuid not null references public.couriers(id) on delete cascade,
  kind text not null check (kind in ('OFFERED', 'ASSIGNED', 'READY', 'REASSIGNED', 'CANCELLED')),
  assignment_version integer not null,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  finished_at timestamptz,
  result text
);
alter table public.delivery_notification_outbox enable row level security;
revoke all on public.delivery_notification_outbox from public, anon, authenticated;
grant select, update, delete on public.delivery_notification_outbox to service_role;
create index delivery_notification_pending_idx on public.delivery_notification_outbox(available_at)
  where finished_at is null;

create table public.delivery_latest_locations (
  assignment_id uuid primary key references public.delivery_assignments(id) on delete cascade,
  courier_id uuid not null references public.couriers(id) on delete cascade,
  assignment_version integer not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy double precision not null check (accuracy between 0 and 200),
  heading double precision check (heading >= 0 and heading < 360),
  speed double precision check (speed between 0 and 100),
  captured_at timestamptz not null,
  received_at timestamptz not null default now()
);
alter table public.delivery_latest_locations enable row level security;
revoke all on public.delivery_latest_locations from public, anon, authenticated;
grant select on public.delivery_latest_locations to authenticated, service_role;
create policy delivery_latest_locations_staff on public.delivery_latest_locations
  for select to authenticated using (
    public.is_staff() and (select count(*) = 2 from public.settings
      where key in ('delivery_module_enabled', 'delivery_live_tracking_enabled') and value = 'true'::jsonb)
  );
alter publication supabase_realtime add table public.delivery_latest_locations;

insert into public.settings(key, value, is_public) values
  ('delivery_live_tracking_enabled', 'false'::jsonb, false),
  ('delivery_push_enabled', 'false'::jsonb, false)
on conflict (key) do nothing;

create function public.record_delivery_location(
  p_id uuid, p_courier_id uuid, p_version integer, p_latitude double precision,
  p_longitude double precision, p_accuracy double precision, p_heading double precision,
  p_speed double precision, p_captured_at timestamptz
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_job public.delivery_assignments%rowtype;
  v_order_id uuid;
  v_on_route boolean;
  v_enabled integer;
begin
  select count(*) into v_enabled from (
    select key from public.settings
    where key in ('delivery_module_enabled', 'delivery_live_tracking_enabled') and value = 'true'::jsonb
    order by key for share
  ) flags;
  if v_enabled <> 2 then
    return 'TRACKING_DISABLED';
  end if;
  if p_captured_at is null or p_captured_at not between now() - interval '2 minutes' and now() + interval '15 seconds' then
    return 'STALE_LOCATION';
  end if;

  select order_id into v_order_id from public.delivery_assignments where id = p_id;
  select status::text = 'EN_CAMINO' into v_on_route from public.orders
    where id = v_order_id for update;
  select * into v_job from public.delivery_assignments where id = p_id for update;
  if v_on_route is not true or v_job.status is distinct from 'ASSIGNED'
    or v_job.courier_id is distinct from p_courier_id or v_job.version is distinct from p_version
    or not exists (select 1 from public.couriers
      where id = p_courier_id and active and auth_user_id is not null) then
    return 'STALE_ASSIGNMENT';
  end if;

  insert into public.delivery_latest_locations as prior
    (assignment_id, courier_id, assignment_version, latitude, longitude, accuracy, heading, speed, captured_at)
  values (p_id, p_courier_id, p_version, p_latitude, p_longitude, p_accuracy, p_heading, p_speed, p_captured_at)
  on conflict (assignment_id) do update set
    courier_id = excluded.courier_id,
    assignment_version = excluded.assignment_version,
    latitude = excluded.latitude,
    longitude = excluded.longitude,
    accuracy = excluded.accuracy,
    heading = excluded.heading,
    speed = excluded.speed,
    captured_at = excluded.captured_at,
    received_at = excluded.received_at
  where prior.captured_at < excluded.captured_at
    and prior.received_at <= now() - interval '4 seconds';
  if not found then return 'LOCATION_IGNORED'; end if;
  return 'RECORDED';
end;
$$;

create function public.enqueue_delivery_push(
  p_assignment_id uuid, p_courier_id uuid, p_kind text, p_version integer, p_pool boolean default false
) returns void language sql security definer set search_path = '' as $$
  insert into public.delivery_notification_outbox
    (assignment_id, device_id, courier_id, kind, assignment_version)
  select p_assignment_id, d.id, d.courier_id, p_kind, p_version
  from public.delivery_devices d
  join public.couriers c on c.id = d.courier_id
  where c.active and c.auth_user_id is not null
    and ((p_pool and c.available) or (not p_pool and d.courier_id = p_courier_id))
    and (select count(*) = 2 from public.settings
      where key in ('delivery_module_enabled', 'delivery_push_enabled') and value = 'true'::jsonb);
$$;

create function public.on_delivery_assignment_provider_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.status <> 'ASSIGNED' or new.version <> old.version or new.courier_id is distinct from old.courier_id then
      delete from public.delivery_latest_locations where assignment_id = new.id;
    end if;
    if (new.courier_id is distinct from old.courier_id or new.status = 'CANCELLED')
        and old.status = 'ASSIGNED' then
      perform public.enqueue_delivery_push(new.id, old.courier_id,
        case when exists (select 1 from public.orders
          where id = new.order_id and status <> 'CANCELADO'
            and courier_id is not null and courier_id is distinct from old.courier_id)
          then 'REASSIGNED' else 'CANCELLED' end, new.version);
    end if;
    if new.status = old.status and new.courier_id is not distinct from old.courier_id then
      return new;
    end if;
  end if;
  if new.status = 'OFFERED' then
    perform public.enqueue_delivery_push(new.id, null, 'OFFERED', new.version, true);
  elsif new.status = 'ASSIGNED' and new.mode <> 'EXTERNAL_MANUAL' then
    perform public.enqueue_delivery_push(new.id, new.courier_id, 'ASSIGNED', new.version);
  end if;
  return new;
end;
$$;

create trigger delivery_assignment_provider_change after insert or update on public.delivery_assignments
for each row execute function public.on_delivery_assignment_provider_change();

create function public.on_delivery_order_provider_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_job public.delivery_assignments%rowtype;
begin
  select * into v_job from public.delivery_assignments
    where order_id = new.id and status = 'ASSIGNED' and mode <> 'EXTERNAL_MANUAL';
  if found and new.status = 'LISTO' and old.status is distinct from new.status then
    perform public.enqueue_delivery_push(v_job.id, v_job.courier_id, 'READY', v_job.version);
  end if;
  if new.status <> 'EN_CAMINO' and old.status = 'EN_CAMINO' then
    delete from public.delivery_latest_locations l using public.delivery_assignments a
      where l.assignment_id = a.id and a.order_id = new.id;
  end if;
  return new;
end;
$$;

create trigger delivery_order_provider_change after update of status on public.orders
for each row execute function public.on_delivery_order_provider_change();

create function public.on_delivery_tracking_disabled()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.delivery_latest_locations;
  return new;
end;
$$;
create trigger delivery_tracking_disabled after update of value on public.settings
for each row when (old.value = 'true'::jsonb and new.value <> 'true'::jsonb
  and new.key in ('delivery_module_enabled', 'delivery_live_tracking_enabled'))
execute function public.on_delivery_tracking_disabled();

create function public.claim_delivery_notification_batch()
returns setof public.delivery_notification_outbox
language plpgsql security definer set search_path = '' as $$
begin
  update public.delivery_notification_outbox
    set finished_at = now(), result = 'attempts_exhausted'
    where finished_at is null and available_at <= now() and attempts >= 5;
  return query
    with batch as (
      select id from public.delivery_notification_outbox
      where finished_at is null and available_at <= now() and attempts < 5
      order by available_at, id limit 10 for update skip locked
    )
    update public.delivery_notification_outbox o
    set attempts = o.attempts + 1, available_at = now() + interval '2 minutes'
    from batch where batch.id = o.id returning o.*;
end;
$$;

revoke execute on function public.record_delivery_location(uuid, uuid, integer, double precision, double precision, double precision, double precision, double precision, timestamptz) from public, anon, authenticated;
grant execute on function public.record_delivery_location(uuid, uuid, integer, double precision, double precision, double precision, double precision, double precision, timestamptz) to service_role;
revoke execute on function public.claim_delivery_notification_batch() from public, anon, authenticated;
grant execute on function public.claim_delivery_notification_batch() to service_role;
revoke execute on function public.enqueue_delivery_push(uuid, uuid, text, integer, boolean) from public, anon, authenticated;
revoke execute on function public.on_delivery_assignment_provider_change() from public, anon, authenticated;
revoke execute on function public.on_delivery_order_provider_change() from public, anon, authenticated;
revoke execute on function public.on_delivery_tracking_disabled() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
