begin;
-- Only toggle visibility. Never remove references or post stock adjustments.
create function public.set_inventory_visibility(ids uuid[], make_active boolean)
returns void language plpgsql security definer set search_path='' as $$
declare
  item record;
  seen integer:=0;
begin
  if auth.uid() is null or public.is_staff() is not true then raise exception 'Acceso restringido'; end if;
  if make_active is null or coalesce(cardinality(ids),0) not between 1 and 100 then
    raise exception 'Selecciona entre 1 y 100 insumos';
  end if;
  perform pg_advisory_xact_lock(hashtext('tetsu-stocktake'));
  for item in select id,name,current_stock,is_active from public.inventory_items
    where id=any(ids) order by id for update
  loop
    seen:=seen+1;
    if item.is_active is not distinct from make_active then
      raise exception 'Cambió el estado de %. Actualiza la lista.',item.name;
    end if;
    if not make_active then
      if item.current_stock is distinct from 0 then
        raise exception '% tiene existencias. Revisa el conteo antes de archivarlo.',item.name;
      end if;
      if exists(select from public.product_consumptions where inventory_item_id=item.id)
        or exists(select from public.addon_consumptions where inventory_item_id=item.id) then
        raise exception '% está en una receta o adición. Reemplázalo allí antes de archivarlo.',item.name;
      end if;
      if exists(select from public.staff_meal_templates t where t.ingredients @> jsonb_build_array(jsonb_build_object('id',item.id))) then
        raise exception '% está en una preparación del equipo. Actualiza esa preparación primero.',item.name;
      end if;
    end if;
  end loop;
  if seen<>cardinality(ids) then raise exception 'Actualiza la selección de insumos'; end if;
  update public.inventory_items set is_active=make_active where id=any(ids);
end $$;
revoke execute on function public.set_inventory_visibility(uuid[],boolean) from public,anon;
grant execute on function public.set_inventory_visibility(uuid[],boolean) to authenticated;
notify pgrst,'reload schema';
commit;
