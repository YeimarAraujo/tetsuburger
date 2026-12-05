begin;

create table public.delivery_rate_plans (
  id uuid primary key default gen_random_uuid(),
  kitchen_name text not null check (length(trim(kitchen_name)) between 1 and 100),
  kitchen_city text not null,
  kitchen_department text not null,
  kitchen_country text not null default 'CO',
  kitchen_latitude double precision not null check (kitchen_latitude between -90 and 90),
  kitchen_longitude double precision not null check (kitchen_longitude between -180 and 180),
  time_zone text not null default 'America/Bogota' check (time_zone = 'America/Bogota'),
  active boolean not null default false,
  base_fee integer not null check (base_fee between 1 and 1000000),
  included_meters integer not null check (included_meters between 0 and 100000),
  step_meters integer not null check (step_meters between 1 and 100000),
  step_fee integer not null check (step_fee between 0 and 1000000),
  maximum_meters integer not null check (maximum_meters between greatest(1, included_meters) and 100000),
  rounding_step integer not null check (rounding_step between 1 and 1000000),
  quote_minutes integer not null check (quote_minutes between 1 and 60),
  time_rules jsonb not null default '[]' check (jsonb_typeof(time_rules) = 'array'),
  created_at timestamptz not null default now()
);
create unique index delivery_one_active_rate_plan on public.delivery_rate_plans (active) where active;

create table public.delivery_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 100),
  mode text not null check (mode in ('NORMAL','SURCHARGE','FIXED','MANUAL','BLOCKED')),
  amount integer not null default 0 check (amount between 0 and 1000000),
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  radius_meters integer check (radius_meters between 1 and 20000),
  active boolean not null default true,
  check (num_nonnulls(latitude, longitude, radius_meters) in (0, 3)),
  check ((mode = 'FIXED' and amount > 0) or mode = 'SURCHARGE' or (mode not in ('FIXED','SURCHARGE') and amount = 0))
);
create unique index delivery_zones_name on public.delivery_zones (lower(trim(name)));

create table public.delivery_quotes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid unique references public.orders(id) on delete restrict,
  rate_plan_id uuid references public.delivery_rate_plans(id) on delete restrict,
  zone_id uuid references public.delivery_zones(id) on delete restrict,
  session_hash text not null check (session_hash ~ '^[0-9a-f]{64}$'),
  address_hash text not null check (address_hash ~ '^[0-9a-f]{64}$'),
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  kitchen_latitude double precision check (kitchen_latitude between -90 and 90),
  kitchen_longitude double precision check (kitchen_longitude between -180 and 180),
  status text not null check (status in ('QUOTED','MANUAL_REQUIRED','CONSUMED','INVALIDATED')),
  fee integer check (fee between 1 and 1000000),
  breakdown jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check (expires_at > created_at),
  check (num_nonnulls(latitude, longitude) in (0, 2)),
  check (status <> 'QUOTED' or fee is not null),
  check (status <> 'MANUAL_REQUIRED' or fee is null),
  check ((status = 'CONSUMED') = (order_id is not null))
);
create index delivery_quote_expiration on public.delivery_quotes (expires_at) where order_id is null;

alter table public.delivery_rate_plans enable row level security;
alter table public.delivery_zones enable row level security;
alter table public.delivery_quotes enable row level security;
revoke all on public.delivery_rate_plans, public.delivery_zones, public.delivery_quotes from public, anon, authenticated;
grant select, insert, update, delete on public.delivery_rate_plans, public.delivery_zones, public.delivery_quotes to service_role;

insert into public.settings (key, value, is_public) values
  ('delivery_module_enabled', 'false'::jsonb, true),
  ('delivery_dynamic_pricing_enabled', 'false'::jsonb, true)
on conflict (key) do update set is_public = true;

create function public.save_quoted_order(
  p_header jsonb, p_lines jsonb, p_gift jsonb, p_attempt uuid,
  p_quote uuid, p_session_hash text, p_address_hash text
) returns jsonb language plpgsql set search_path = public as $$
declare
  q public.delivery_quotes%rowtype;
  saved jsonb;
  fee integer;
  has_promotion boolean := coalesce((p_header->>'free_delivery')::boolean, false);
begin
  if p_attempt is null or p_header->>'origin' is distinct from 'WEB'
    or p_header->>'delivery_type' is distinct from 'DOMICILIO' then
    raise exception 'El pedido no es válido para esta cotización.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_attempt::text, 0));
  if exists (select 1 from public.orders where checkout_attempt = p_attempt) then
    return public.save_order(p_header, p_lines, p_gift, p_attempt);
  end if;

  select * into q from public.delivery_quotes where id = p_quote for update;
  if not found or q.status not in ('QUOTED','MANUAL_REQUIRED')
    or q.session_hash is distinct from p_session_hash
    or q.address_hash is distinct from p_address_hash
    or q.expires_at <= clock_timestamp()
    or exists (select 1 from public.delivery_zones z where z.id = q.zone_id and (z.mode = 'BLOCKED' or not z.active)) then
    raise exception 'Cotiza el domicilio de nuevo antes de confirmar.';
  end if;

  fee := case when has_promotion then 0 else coalesce(q.fee, 0) end;
  p_header := p_header || jsonb_build_object(
    'delivery_fee', fee,
    'delivery_fee_pending', q.fee is null and not has_promotion,
    'delivery_subsidy', case when has_promotion then q.fee else null end,
    'total', (p_header->>'subtotal')::numeric + fee
  );
  saved := public.save_order(p_header, p_lines, p_gift, p_attempt);
  update public.delivery_quotes set status = 'CONSUMED', order_id = (saved->>'orderId')::uuid where id = q.id;
  return saved;
end;
$$;
revoke all on function public.save_quoted_order(jsonb,jsonb,jsonb,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.save_quoted_order(jsonb,jsonb,jsonb,uuid,uuid,text,text) to service_role;

create function public.activate_delivery_rate_plan(p_plan jsonb) returns void
language plpgsql set search_path = public as $$
declare
  plan public.delivery_rate_plans;
begin
  plan := jsonb_populate_record(null::public.delivery_rate_plans, p_plan);
  perform pg_advisory_xact_lock(420049);
  update public.delivery_rate_plans set active = false where active;
  insert into public.delivery_rate_plans (
    kitchen_name, kitchen_city, kitchen_department, kitchen_latitude, kitchen_longitude, active,
    base_fee, included_meters, step_meters, step_fee, maximum_meters, rounding_step, quote_minutes, time_rules
  ) values (
    plan.kitchen_name, plan.kitchen_city, plan.kitchen_department, plan.kitchen_latitude, plan.kitchen_longitude, true,
    plan.base_fee, plan.included_meters, plan.step_meters, plan.step_fee, plan.maximum_meters,
    plan.rounding_step, plan.quote_minutes, plan.time_rules
  );
end;
$$;
revoke all on function public.activate_delivery_rate_plan(jsonb) from public, anon, authenticated;
grant execute on function public.activate_delivery_rate_plan(jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
