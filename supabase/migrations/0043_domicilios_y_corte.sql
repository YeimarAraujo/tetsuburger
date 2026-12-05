begin;
alter table public.orders
  add column delivery_fee_pending boolean not null default false,
  add column delivery_subsidy numeric(12,2) check (delivery_subsidy >= 0),
  add constraint delivery_pending_valid check (not delivery_fee_pending or
    (delivery_type = 'DOMICILIO' and delivery_fee = 0 and not free_delivery and delivery_subsidy is null)),
  add constraint delivery_subsidy_valid check (delivery_subsidy is null or
    (delivery_type = 'DOMICILIO' and delivery_fee = 0));

-- Se ejecuta después de los triggers de asignación de 0042.
create function public.apply_order_delivery_terms() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.status in ('ENTREGADO','CANCELADO') and
    (new.delivery_fee_pending, new.delivery_subsidy, new.delivery_fee) is distinct from
    (old.delivery_fee_pending, old.delivery_subsidy, old.delivery_fee) then
    raise exception 'El pedido ya está finalizado.';
  end if;
  if new.courier_id is not null then
    new.courier_rate := new.delivery_fee + coalesce(new.delivery_subsidy, 0);
  end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('EN_CAMINO','ENTREGADO') then
    if new.delivery_fee_pending then raise exception 'Confirma el valor del domicilio en Editar cobro.'; end if;
    if new.free_delivery and new.delivery_type = 'DOMICILIO' and new.delivery_subsidy is null then
      raise exception 'Registra cuánto paga Tetsu por el domicilio en Editar cobro.';
    end if;
  end if;
  return new;
end;
$$;
create trigger zz_delivery_terms before insert or update on public.orders
  for each row execute function public.apply_order_delivery_terms();

alter function public.get_order_confirmation(uuid) rename to order_confirmation_before_delivery_terms;
revoke all on function public.order_confirmation_before_delivery_terms(uuid) from public, anon, authenticated;
create function public.get_order_confirmation(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select public.order_confirmation_before_delivery_terms(p_token) ||
    jsonb_build_object('delivery_fee_pending', o.delivery_fee_pending, 'delivery_subsidized', o.delivery_subsidy is not null)
  from public.orders o where o.confirmation_token = p_token;
$$;
revoke all on function public.get_order_confirmation(uuid) from public;
grant execute on function public.get_order_confirmation(uuid) to anon, authenticated;

create index orders_delivered_date on public.orders(delivered_at) where status = 'ENTREGADO';

create function public.close_operating_day(p_day date, p_actor uuid)
returns void language plpgsql set search_path = public as $$
declare
  day_start timestamptz := p_day::timestamp at time zone 'America/Bogota';
  day_end timestamptz := (p_day + 1)::timestamp at time zone 'America/Bogota';
begin
  perform pg_advisory_xact_lock(420042);
  if p_day > (now() at time zone 'America/Bogota')::date then raise exception 'Fecha inválida'; end if;
  with delivered as (
    select * from orders where status = 'ENTREGADO' and delivered_at >= day_start and delivered_at < day_end
  ), sales as (
    select count(*) as deliveries, coalesce(sum(subtotal - final_adjustment), 0) as net,
      coalesce(sum(delivery_subsidy), 0) as subsidy,
      count(*) filter (where payment_method = 'MIXTO') as mixed,
      coalesce(sum(s.cash_part), 0) as cash, coalesce(sum(s.transfer_part), 0) as bank
    from delivered d cross join lateral order_payment_split(d.payment_method, greatest(0,d.subtotal - d.final_adjustment), d.transfer_amount) s
  ), costs as (
    select coalesce(sum(order_cogs(d.id)),0) as total from delivered d
  ), historical_cost as (
    select coalesce(sum(i.quantity * coalesce(p.cost,0)),0) as fallback,
      count(*) filter (where coalesce(p.cost,0) <= 0) as missing
    from delivered d join order_items i on i.order_id = d.id left join products p on p.id = i.product_id
    where i.unit_cost = 0 and i.product_id is not null
  ), expenses_day as (
    select coalesce(sum(e.amount) filter (where not c.included_in_product_cost),0) as operating,
      coalesce(sum(e.amount) filter (where c.included_in_product_cost),0) as included
    from expenses e join expense_categories c on c.id = e.expense_category_id where e.expense_date = p_day
  ), intake as (
    select count(*) as placed, count(*) filter (where status='CANCELADO') as cancelled
    from orders where created_at >= day_start and created_at < day_end
  )
  insert into daily_closings (closing_date,created_by,orders_count,sales_total,expenses_total,estimated_profit,details)
  select p_day,p_actor,s.deliveries,s.net,e.operating+s.subsidy,
    s.net-c.total-h.fallback-e.operating-s.subsidy,
    jsonb_build_object('by_payment',jsonb_build_object('EFECTIVO',s.cash,'TRANSFERENCIA',s.bank),
      'mixed_orders',s.mixed,'total_orders',i.placed,'cancelled_orders',i.cancelled,
      'subtotal_sales',s.net,'delivered_orders',s.deliveries,'cogs_total',c.total+h.fallback,
      'missing_cost_products',h.missing,'expenses_in_product_cost',e.included,
      'delivery_subsidy',s.subsidy,'includes_domicilios',false,'sales_date_basis','delivered_at')
  from sales s cross join costs c cross join historical_cost h cross join expenses_day e cross join intake i;
end;
$$;
revoke all on function public.close_operating_day(date,uuid) from public,anon,authenticated;
grant execute on function public.close_operating_day(date,uuid) to service_role;
commit;
