-- Cola liviana de comandas. No guarda PNG, PDF ni datos del cliente duplicados.
begin;

create table public.print_settings (
  singleton boolean primary key default true check (singleton),
  auto_enabled boolean not null default false
);
insert into public.print_settings(singleton) values (true);
alter table public.print_settings enable row level security;
revoke all on public.print_settings from public, anon, authenticated;
grant select, update on public.print_settings to service_role;

create table public.print_jobs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  request_id uuid unique,
  kind text not null check (kind in ('auto','manual','copy')),
  status text not null default 'queued' check (status in ('queued','dispatching','sent','confirmed','failed','unknown','cancelled')),
  dispatch_token uuid,
  requested_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'auto' and request_id is null) or (kind <> 'auto' and request_id is not null))
);
alter table public.print_jobs enable row level security;
revoke all on public.print_jobs from public, anon, authenticated;
grant select, insert, update, delete on public.print_jobs to service_role;
create unique index print_jobs_auto_once on public.print_jobs(order_id) where kind = 'auto';
create unique index print_jobs_one_active on public.print_jobs(order_id) where status in ('queued','dispatching');
create index print_jobs_pending on public.print_jobs(created_at, id) where status='queued';
create index print_jobs_actor_rate on public.print_jobs(requested_by,created_at) where requested_by is not null;
create index print_jobs_order_history on public.print_jobs(order_id, created_at desc, id desc);
create index print_jobs_retention on public.print_jobs(updated_at) where status in ('sent','confirmed','cancelled');
create index print_jobs_dispatch on public.print_jobs(updated_at) where status='dispatching';

-- Transacción del pedido: nunca se encola un pedido sin confirmar automáticamente.
create function public.print_order_transition() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status::text = 'CANCELADO' then
    update public.print_jobs set status='cancelled', updated_at=now()
      where order_id=new.id and status='queued';
    return new;
  end if;
  if new.status::text <> 'CONFIRMADO' then return new; end if;
  if tg_op='UPDATE' then
    if old.status is not distinct from new.status then return new; end if;
  end if;
  if (select auto_enabled from public.print_settings where singleton) then
    insert into public.print_jobs(order_id,kind) values(new.id,'auto')
      on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.print_order_transition() from public, anon, authenticated;
create trigger orders_print_on_confirmation after insert or update of status on public.orders
  for each row execute function public.print_order_transition();

-- Recuperación conservadora: nunca se vuelve a enviar automáticamente un trabajo
-- cuyo resultado físico puede ser incierto. Los pendientes permanecen en cola.
create function public.print_maintain() returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.print_jobs set status='unknown',updated_at=now()
    where status='dispatching' and updated_at < now() - interval '15 minutes';
  delete from public.print_jobs where id in (
    select id from public.print_jobs where status in ('sent','confirmed','cancelled')
      and updated_at < now() - interval '30 days' order by updated_at limit 500
  );
end $$;

-- Idempotencia de solicitud + bloqueo por pedido + índice único de trabajo activo.
create function public.print_enqueue(p_order uuid,p_request uuid,p_actor uuid,p_copy boolean,p_expected uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare j public.print_jobs; s text;
begin
  if p_order is null or p_request is null or p_actor is null or p_copy is null then
    raise exception 'invalid request' using errcode='22023';
  end if;
  perform public.print_maintain();
  select status::text into s from public.orders where id=p_order for update;
  if not found or s in ('CANCELADO','PENDIENTE') then return null; end if;
  select * into j from public.print_jobs where request_id=p_request;
  if found then
    if j.order_id<>p_order or j.requested_by<>p_actor then
      raise exception 'request conflict' using errcode='22023';
    end if;
    return jsonb_build_object('id',j.id,'status',j.status);
  end if;
  select * into j from public.print_jobs where order_id=p_order
    and status in ('queued','dispatching') limit 1;
  if found then return jsonb_build_object('id',j.id,'status',j.status); end if;
  select * into j from public.print_jobs where order_id=p_order order by created_at desc,id desc limit 1;
  if found and (not p_copy or j.id is distinct from p_expected) then
    return jsonb_build_object('id',j.id,'status',j.status);
  end if;
  if p_copy and not found then return null; end if;
  -- Limita copias intencionales y protege de solicitudes repetidas.
  if (select count(*) from public.print_jobs where order_id=p_order
      and created_at > now()-interval '1 minute') >= 3 then
    raise exception 'copy rate limit' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(781552802,hashtext(p_actor::text));
  if (select count(*) from public.print_jobs where requested_by=p_actor
      and created_at > now()-interval '1 minute') >= 60 then
    raise exception 'operator rate limit' using errcode='22023';
  end if;
  insert into public.print_jobs(order_id, request_id, requested_by, kind)
    values(p_order,p_request,p_actor,case when p_copy then 'copy' else 'manual' end)
    returning * into j;
  return jsonb_build_object('id',j.id,'status',j.status);
end $$;

-- Solo un consumidor puede iniciar un envío. No hay expiración que permita
-- reimprimir automáticamente. La carga es una lectura de los datos originales.
create function public.print_claim() returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare j public.print_jobs; payload jsonb;
begin
  perform pg_advisory_xact_lock(781552801);
  perform public.print_maintain();
  if exists (select 1 from public.print_jobs where status='dispatching') then return null; end if;
  select * into j from public.print_jobs where status='queued'
    order by created_at,id limit 1 for update skip locked;
  if not found then return null; end if;
  -- No imprimir automáticamente una comanda atrasada de cocina ya entregada.
  select jsonb_build_object(
    'order', to_jsonb(o) || jsonb_build_object('items',coalesce((
      select jsonb_agg(to_jsonb(i) || jsonb_build_object('order_item_addons',coalesce((
          select jsonb_agg(to_jsonb(a) order by a.id) from public.order_item_addons a where a.order_item_id=i.id
        ),'[]'::jsonb)) order by i.id) from public.order_items i where i.order_id=o.id
    ),'[]'::jsonb)),
    'changes',coalesce((
      select jsonb_agg(
        case when v.quantity=0 then 'Sin '||coalesce(inv.name,'Insumo')
        else coalesce(inv.name,'Insumo')||' · '||v.quantity::text||' '||coalesce(inv.unit::text,'unidad')||' en total' end
        order by inv.name,v.inventory_item_id)
      from public.order_consumption_overrides v left join public.inventory_items inv on inv.id=v.inventory_item_id
      where v.order_id=o.id
    ),'[]'::jsonb),
    'courier',case when o.courier_external then coalesce(o.delivery_external_provider,'Externo') else c.name end
  ) into payload
  from public.orders o left join public.couriers c on c.id=o.courier_id
  where o.id=j.order_id and o.status::text <> 'CANCELADO'
    and (j.kind <> 'auto' or o.status::text not in ('ENTREGADO','EN_CAMINO'));
  if payload is null then
    update public.print_jobs set status='cancelled',updated_at=now() where id=j.id;
    return null;
  end if;
  update public.print_jobs set status='dispatching',dispatch_token=gen_random_uuid(),updated_at=now()
    where id=j.id returning * into j;
  return jsonb_build_object('id',j.id,'token',j.dispatch_token,'kind',j.kind) || payload;
end $$;

-- Resultado correlacionado con el token del envío. ACK repetible, incluso
-- después de una desconexión. Nunca modificar trabajos ajenos ni reenviarlos.
create function public.print_report(p_job uuid,p_dispatch uuid,p_status text) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare j public.print_jobs;
begin
  if p_status is null or p_status not in ('sent','confirmed','failed','unknown','cancelled') then
    return false;
  end if;
  select * into j from public.print_jobs where id=p_job and dispatch_token=p_dispatch for update;
  if not found then return false; end if;
  if j.status=p_status then return true; end if;
  if j.status='confirmed' and p_status='sent' then return true; end if;
  if j.status='dispatching' or (j.status='unknown' and p_status in ('sent','confirmed'))
    or (j.status='sent' and p_status='confirmed') then
    update public.print_jobs set status=p_status,updated_at=now() where id=j.id;
    return true;
  end if;
  return false;
end $$;

revoke all on function public.print_maintain() from public,anon,authenticated;
revoke all on function public.print_enqueue(uuid,uuid,uuid,boolean,uuid) from public,anon,authenticated;
revoke all on function public.print_claim() from public,anon,authenticated;
revoke all on function public.print_report(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.print_maintain() to service_role;
grant execute on function public.print_enqueue(uuid,uuid,uuid,boolean,uuid) to service_role;
grant execute on function public.print_claim() to service_role;
grant execute on function public.print_report(uuid,uuid,text) to service_role;
commit;
