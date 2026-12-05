begin;
alter table public.orders
  add column delivery_external_provider text check (char_length(delivery_external_provider) between 1 and 100),
  add column delivery_external_cost numeric(12,2) check (delivery_external_cost >= 0),
  add constraint external_delivery_cost_pair check (
    (delivery_external_provider is null and delivery_external_cost is null)
    or (courier_external and delivery_external_provider is not null and delivery_external_cost is not null)
  );

create function public.clear_external_delivery_cost() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not new.courier_external then
    new.delivery_external_provider := null;
    new.delivery_external_cost := null;
  end if;
  return new;
end;
$$;
create trigger clear_external_delivery_cost before update of courier_external on public.orders
  for each row execute function public.clear_external_delivery_cost();

create function public.assign_external_delivery(p_order uuid, p_provider text, p_cost numeric, p_actor uuid)
returns void language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.settings where key = 'delivery_external_manual_enabled' and value = 'true'::jsonb) then
    raise exception 'Las nuevas asignaciones externas están pausadas.';
  end if;
  if p_provider is null or char_length(trim(p_provider)) not between 1 and 100
    or p_cost is null or p_cost < 0 or p_cost <> round(p_cost,2) or p_cost >= 10000000000 then
    raise exception 'Confirma el proveedor y el costo del servicio externo.';
  end if;
  perform public.assign_courier(p_order,null,true,p_actor);
  update public.orders set delivery_external_provider = trim(p_provider), delivery_external_cost = p_cost
    where id = p_order;
end;
$$;
revoke all on function public.clear_external_delivery_cost(), public.assign_external_delivery(uuid,text,numeric,uuid)
  from public, anon, authenticated;
grant execute on function public.assign_external_delivery(uuid,text,numeric,uuid) to service_role;
notify pgrst, 'reload schema';
commit;
