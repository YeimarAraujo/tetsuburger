-- Tetsu Print: cada pedido puede tener un recibo de cliente y una comanda interna.
-- 0068 permanece intacta; los trabajos históricos siguen siendo copia cliente.
-- Aplicar antes de publicar la web v0.4.3. No encola ni borra pedidos.
begin;

alter table public.print_jobs
  add column document_type text not null default 'customer'
    check (document_type in ('customer','internal'))
    check (kind <> 'auto' or document_type='customer');

drop index public.print_jobs_one_active;
create unique index print_jobs_one_active on public.print_jobs(order_id,document_type)
  where status in ('queued','dispatching');
create index print_jobs_document_history
  on public.print_jobs(order_id,document_type,created_at desc,id desc);

-- La transición automática existente sigue usando el default customer.
-- Idempotencia por documento, límites globales por pedido y operador.
create or replace function public.print_enqueue_document(p_order uuid,p_request uuid,p_actor uuid,p_copy boolean,p_expected uuid,p_document text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare j public.print_jobs; s text;
begin
  if p_order is null or p_request is null or p_actor is null or p_copy is null or p_document is null or p_document not in ('customer','internal') then
    raise exception 'invalid request' using errcode='22023';
  end if;
  perform public.print_maintain();
  select status::text into s from public.orders where id=p_order for update;
  if not found or s in ('CANCELADO','PENDIENTE') then return null; end if;
  select * into j from public.print_jobs where request_id=p_request;
  if found then
    if j.order_id<>p_order or j.requested_by<>p_actor or j.document_type<>p_document then
      raise exception 'request conflict' using errcode='22023';
    end if;
    return jsonb_build_object('id',j.id,'status',j.status);
  end if;
  select * into j from public.print_jobs where order_id=p_order and document_type=p_document
    and status in ('queued','dispatching') limit 1;
  if found then return jsonb_build_object('id',j.id,'status',j.status); end if;
  select * into j from public.print_jobs where order_id=p_order and document_type=p_document order by created_at desc,id desc limit 1;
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
  insert into public.print_jobs(order_id, request_id, requested_by, kind, document_type)
    values(p_order,p_request,p_actor,case when p_copy then 'copy' else 'manual' end,p_document)
    returning * into j;
  return jsonb_build_object('id',j.id,'status',j.status);
end $$;


-- Serialización física global; los agentes antiguos solo reclaman customer.
create or replace function public.print_claim_document(p_allow_internal boolean) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare j public.print_jobs; payload jsonb;
begin
  perform pg_advisory_xact_lock(781552801);
  perform public.print_maintain();
  if exists (select 1 from public.print_jobs where status='dispatching') then return null; end if;
  select * into j from public.print_jobs where status='queued'
    and (document_type='customer' or p_allow_internal is true)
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
    'courier',case when o.courier_external then coalesce(to_jsonb(o)->>'delivery_external_provider','Externo') else c.name end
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
  return jsonb_build_object('id',j.id,'token',j.dispatch_token,'kind',j.kind,'document_type',j.document_type) || payload;
end $$;


-- Adaptadores de compatibilidad con despliegues anteriores.
create or replace function public.print_enqueue(p_order uuid,p_request uuid,p_actor uuid,p_copy boolean,p_expected uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select public.print_enqueue_document(p_order,p_request,p_actor,p_copy,p_expected,'customer');
$$;
create or replace function public.print_claim()
returns jsonb language sql security invoker set search_path = '' as $$
  select public.print_claim_document(false);
$$;

revoke all on function public.print_enqueue_document(uuid,uuid,uuid,boolean,uuid,text) from public,anon,authenticated;
revoke all on function public.print_claim_document(boolean) from public,anon,authenticated;
revoke all on function public.print_enqueue(uuid,uuid,uuid,boolean,uuid) from public,anon,authenticated;
revoke all on function public.print_claim() from public,anon,authenticated;
grant execute on function public.print_enqueue_document(uuid,uuid,uuid,boolean,uuid,text) to service_role;
grant execute on function public.print_claim_document(boolean) to service_role;
grant execute on function public.print_enqueue(uuid,uuid,uuid,boolean,uuid) to service_role;
grant execute on function public.print_claim() to service_role;
notify pgrst, 'reload schema';
commit;
