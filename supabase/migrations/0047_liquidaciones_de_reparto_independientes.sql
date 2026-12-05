begin;

-- La liquidación se genera desde Domiciliarios y conserva el corte en Bogotá.
create or replace function public.prepare_courier_settlements(p_day date) returns void language plpgsql set search_path = public as $$
declare
  cutoff timestamptz := (p_day + 1)::timestamp at time zone 'America/Bogota';
begin
  if p_day is null or p_day > (now() at time zone 'America/Bogota')::date then
    raise exception 'Fecha inválida';
  end if;
  perform pg_advisory_xact_lock(420042);
  insert into public.courier_settlements (closing_date, courier_id, courier_name)
    select distinct p_day, c.id, c.name
    from public.orders o join public.couriers c on c.id = o.courier_id
    where o.status = 'ENTREGADO' and o.delivered_at < cutoff
      and not exists (select 1 from courier_deliveries d where d.order_id = o.id)
    on conflict (closing_date, courier_id) do nothing;

  insert into public.courier_deliveries (order_id, settlement_id, order_number, delivered_at, rate, cash, cash_compras, fee_paid)
    select o.id, s.id, o.order_number::text, o.delivered_at, o.courier_rate, o.courier_cash,
      coalesce((select -sum(m.amount) from public.caja_movements m
        where m.ref_type = 'courier_cash' and m.ref_id = o.id::text and m.bolsillo = 'COMPRAS' and m.amount < 0), 0),
      o.courier_fee_paid
    from public.orders o join public.courier_settlements s
      on s.courier_id = o.courier_id and s.closing_date = p_day
    where o.status = 'ENTREGADO' and o.delivered_at < cutoff
    on conflict (order_id) do nothing;
end;
$$;

revoke all on function public.prepare_courier_settlements(date) from public, anon, authenticated;
grant execute on function public.prepare_courier_settlements(date) to service_role;

drop trigger if exists trg_snapshot_courier_deliveries on public.daily_closings;

-- El cierre calcula la operación de productos. El reparto se liquida aparte.
create or replace function public.close_operating_day(p_day date, p_actor uuid)
returns void language plpgsql set search_path = public as $$
declare
  day_start timestamptz := p_day::timestamp at time zone 'America/Bogota';
  day_end timestamptz := (p_day + 1)::timestamp at time zone 'America/Bogota';
begin
  if p_day is null or p_day > (now() at time zone 'America/Bogota')::date then raise exception 'Fecha inválida'; end if;
  with delivered as (
    select * from orders where status = 'ENTREGADO' and delivered_at >= day_start and delivered_at < day_end
  ), sales as (
    select count(*) as deliveries, coalesce(sum(subtotal - final_adjustment), 0) as net,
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
  select p_day,p_actor,s.deliveries,s.net,e.operating,
    s.net-c.total-h.fallback-e.operating,
    jsonb_build_object('by_payment',jsonb_build_object('EFECTIVO',s.cash,'TRANSFERENCIA',s.bank),
      'mixed_orders',s.mixed,'total_orders',i.placed,'cancelled_orders',i.cancelled,
      'subtotal_sales',s.net,'delivered_orders',s.deliveries,'cogs_total',c.total+h.fallback,
      'missing_cost_products',h.missing,'expenses_in_product_cost',e.included,
      'includes_domicilios',false,'sales_date_basis','delivered_at')
  from sales s cross join costs c cross join historical_cost h cross join expenses_day e cross join intake i;
end;
$$;
notify pgrst, 'reload schema';

commit;
