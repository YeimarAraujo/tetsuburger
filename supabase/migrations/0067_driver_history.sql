begin;
-- Paginated history for the authenticated driver's server endpoint only.
create or replace function public.driver_history_page(p_courier uuid, p_page integer, p_day date, p_search text, p_state text)
returns jsonb language sql stable security invoker set search_path = '' as $$
with entries as (
 select a.id,a.version,a.status,o.order_number,o.payment_method,
   coalesce(o.driver_handoff_at,o.delivered_at) delivered_at,
   coalesce(o.driver_handoff_at,o.delivered_at) at time zone 'America/Bogota' local_time,
   o.status <> 'ENTREGADO' pending_cash,
   coalesce(o.delivery_fee,0)+coalesce(o.delivery_subsidy,0) rate,
   coalesce(z.name,nullif(left(trim(split_part(o.customer_address,', Barrio: ',2)),90),'')) neighborhood,
   case when a.departed_at is not null and a.handed_at is not null
        then greatest(0,round(extract(epoch from (a.handed_at-a.departed_at)))) end duration_seconds
 from public.delivery_assignments a join public.orders o on o.id=a.order_id
 left join public.delivery_quotes q on q.order_id=o.id
 left join public.delivery_zones z on z.id=q.zone_id
 where a.courier_id=p_courier and a.status in ('ASSIGNED','COMPLETED')
 and (o.status='ENTREGADO' or o.driver_handoff_at is not null)
), matched as (
 select * from entries where (p_day is null or local_time::date=p_day)
 and (p_state='all' or (p_state='pending' and pending_cash) or (p_state='done' and not pending_cash))
 and strpos(lower(concat('#',order_number,' ',neighborhood)),lower(p_search))>0
), slice as (
 select * from matched order by delivered_at desc nulls last,id desc limit 10 offset greatest(0,p_page)*10
), daily as (
 select local_time::date as day,sum(rate) rate from matched
 where local_time::date between (now() at time zone 'America/Bogota')::date-6 and (now() at time zone 'America/Bogota')::date
 group by 1
)
select jsonb_build_object(
 'rows',coalesce((select jsonb_agg(to_jsonb(s)-'local_time' order by delivered_at desc nulls last,id desc) from slice s),'[]'),
 'count',count(*),'total',coalesce(sum(rate),0),
 'daily',coalesce((select jsonb_object_agg(day,rate) from daily),'{}'),'limited',false)
from matched
$$;
revoke all on function public.driver_history_page(uuid,integer,date,text,text) from public,anon,authenticated;
grant execute on function public.driver_history_page(uuid,integer,date,text,text) to service_role;
commit;
