begin;

alter table public.inventory_items add column if not exists storage_zone text not null default '';

alter table public.inventory_movements
  add column if not exists loss_reason text,
  add column if not exists loss_value numeric(18,2),
  add column if not exists food_loss boolean;

-- Snapshot recipe costs on consumption, without rewriting historical sales.
alter table public.order_consumption_logs
  add column if not exists recipe_cost numeric(18,4),
  add column if not exists food_component boolean;

create or replace function public.tetsu_food(c text) returns boolean
language sql immutable set search_path = public as $$
  select c in ('protein','bakery','dairy','produce','sauces','drink','food')
$$;

create or replace function public.snapshot_recipe_cost() returns trigger
language plpgsql set search_path = public as $$
begin
  select i.cost,public.tetsu_food(i.purchase_category)
    into new.recipe_cost,new.food_component from public.inventory_items i where i.id=new.inventory_item_id;
  return new;
end $$;
drop trigger if exists tetsu_recipe_cost on public.order_consumption_logs;
create trigger tetsu_recipe_cost before insert on public.order_consumption_logs
  for each row execute function public.snapshot_recipe_cost();

create or replace function public.inventory_operation(p jsonb) returns void
language plpgsql security invoker set search_path=public as $$
declare
  i public.inventory_items%rowtype;
  kind text:=p->>'kind';
  id_item uuid:=(p->>'inventory_item_id')::uuid;
  q numeric:=(p->>'quantity')::numeric;
  factor numeric:=coalesce((p->>'factor')::numeric,1);
  delta numeric;
  unit_price numeric:=(p->>'unit_cost')::numeric;
  total numeric;
  purchase_id uuid;
  reason text:=p->>'loss_reason';
  day_key text;
  today date:=(now() at time zone 'America/Bogota')::date;
  snapshot jsonb:='[]';
  line jsonb;
  target numeric;
  food_total numeric:=0;
  valid boolean:=true;
begin
  if public.is_staff() is not true then raise exception 'Acceso denegado'; end if;
  if kind='count' then
    if (p->>'day')::date is distinct from today or coalesce(p->>'phase','') not in ('opening','closing') then
      raise exception 'Revisa la fecha del conteo';
    end if;
    day_key:='stocktake:'||today||':'||(p->>'phase');
    perform pg_advisory_xact_lock(hashtext('tetsu-stocktake'));
    if exists(select 1 from public.settings where key=day_key or key='stocktake:'||today||':closing') then
      raise exception 'Este conteo ya se cerró';
    end if;
    for i in select * from public.inventory_items where is_active order by id for update loop
      line:=p->'lines'->i.id::text;
      target:=(line->>'quantity')::numeric;
      if target is null or target<0 or target>999999999.999 or target<>round(target,3)
        or (line->>'version')::timestamptz is distinct from i.updated_at
        or (line->>'expected')::numeric is distinct from i.current_stock then
        raise exception 'Cambió el inventario. Actualiza y vuelve a contar %',i.name;
      end if;
      if i.purchase_category is null or (public.tetsu_food(i.purchase_category) and target>0 and i.cost<=0) then valid:=false; end if;
      if public.tetsu_food(i.purchase_category) then food_total:=food_total+target*i.cost; end if;
      delta:=target-i.current_stock;
      snapshot:=snapshot||jsonb_build_array(jsonb_build_object('id',i.id,'name',i.name,'unit',i.unit,'category',i.purchase_category,
        'counted',target,'expected',i.current_stock,'cost',i.cost,'difference',delta));
      if delta<>0 then
        update public.inventory_items set current_stock=target where id=i.id;
        insert into public.inventory_movements(inventory_item_id,movement_type,quantity,reference,created_by)
          values(i.id,'AJUSTE',delta,'Conteo físico · '||i.current_stock||' → '||target,auth.uid());
      end if;
    end loop;
    if jsonb_array_length(snapshot)=0 or jsonb_array_length(snapshot)<>(select count(*) from jsonb_object_keys(p->'lines')) then
      raise exception 'Actualiza la lista de insumos';
    end if;
    insert into public.settings(key,value,is_public,updated_by) values(day_key,jsonb_build_object(
      'lines',snapshot,'food',case when valid then round(food_total,2) end,'at',clock_timestamp()),false,auth.uid());
    return;
  end if;

  if q is null or q<0 or q>999999999.999 or q<>round(q,3) or (q=0 and kind<>'AJUSTE') then raise exception 'Cantidad inválida'; end if;
  if id_item is not null then
    select * into strict i from public.inventory_items where id=id_item and is_active for update;
  end if;
  if kind='purchase' then
    if factor<=0 or factor>1000000 or q*factor<>round(q*factor,3) or unit_price is null or unit_price<0 then
      raise exception 'Revisa el precio y la conversión a la unidad de inventario';
    end if;
    if id_item is not null and unit_price>0 and round(unit_price/factor,2)=0 then raise exception 'Costo por unidad demasiado pequeño'; end if;
    if id_item is not null and (p->>'stock_unit') is distinct from i.unit then raise exception 'La unidad cambió. Actualiza la compra'; end if;
    total:=round(q*unit_price,2);
    insert into public.production_records(record_date,inventory_item_id,description,quantity,unit,unit_cost,total_cost,notes,from_caja,purchase_category,created_by)
    values((p->>'record_date')::date,id_item,p->>'description',q,p->>'unit',unit_price,total,
      coalesce(p->>'notes','')||case when factor<>1 then ' · 1 '||(p->>'unit')||' = '||factor||' '||i.unit else '' end,
      (p->>'from_caja')::boolean,p->>'purchase_category',auth.uid()) returning id into purchase_id;
    if id_item is not null then
      update public.inventory_items set current_stock=current_stock+q*factor,
        cost=case when unit_price>0 then round(unit_price/factor,2) else cost end where id=id_item;
      insert into public.inventory_movements(inventory_item_id,movement_type,quantity,reference,created_by)
        values(id_item,'ENTRADA',q*factor,'Compra: '||(p->>'description'),auth.uid());
    end if;
    if (p->>'from_caja')::boolean and total>0 then
      insert into public.caja_movements(movement_date,tipo,bolsillo,metodo,amount,description,fuente,ref_type,ref_id,created_by)
      values((p->>'record_date')::date,'COMPRA',p->>'bolsillo',p->>'metodo',-total,p->>'description','Compra de materia prima','production',purchase_id::text,auth.uid());
    end if;
  elsif kind in ('ENTRADA','SALIDA','AJUSTE') and id_item is not null then
    delta:=case kind when 'ENTRADA' then q when 'SALIDA' then -q else q-i.current_stock end;
    if delta=0 then return; end if;
    if reason is not null and (kind<>'SALIDA' or i.cost<=0 or i.purchase_category is null) then raise exception 'Completa costo y categoría antes de registrar la merma'; end if;
    if i.current_stock+delta<0 then raise exception 'Saldo de inventario insuficiente'; end if;
    update public.inventory_items set current_stock=current_stock+delta where id=id_item;
    insert into public.inventory_movements(inventory_item_id,movement_type,quantity,reference,created_by,loss_reason,loss_value,food_loss)
    values(id_item,kind::public.movement_type,case when kind='AJUSTE' then delta else q end,coalesce(p->>'reference',''),auth.uid(),
      reason,case when reason is not null then round(q*i.cost,2) end,case when reason is not null then public.tetsu_food(i.purchase_category) end);
  else raise exception 'Operación inválida'; end if;
end $$;

create or replace function public.kitchen_comparison(first_day date,last_day date) returns jsonb
language sql stable security invoker set search_path=public as $$
  with delivered as (
    select id from public.orders where status='ENTREGADO'
      and created_at>=first_day::timestamp at time zone 'America/Bogota'
      and created_at<(last_day+1)::timestamp at time zone 'America/Bogota'
  ), consumption as (
    select l.*,i.cost as fallback_cost,coalesce(l.food_component,public.tetsu_food(i.purchase_category)) as edible
    from public.order_consumption_logs l join delivered d on d.id=l.order_id
    join public.inventory_items i on i.id=l.inventory_item_id
  )
  select jsonb_build_object(
    'missing', (select count(*) from delivered d where not exists(select 1 from consumption l where l.order_id=d.id)),
    'estimate',exists(select 1 from consumption where recipe_cost is null or food_component is null),
    'theory',case when exists(select 1 from consumption where edible is null or (edible and coalesce(recipe_cost,fallback_cost)<=0))
      then null else (select round(sum(quantity*coalesce(recipe_cost,fallback_cost)),2) from consumption where edible) end,
    'loss',(select coalesce(sum(loss_value),0) from public.inventory_movements where food_loss
      and created_at>=first_day::timestamp at time zone 'America/Bogota'
      and created_at<(last_day+1)::timestamp at time zone 'America/Bogota')
  ) where public.is_staff()
$$;
revoke execute on function public.inventory_operation(jsonb),public.kitchen_comparison(date,date) from public,anon;
grant execute on function public.inventory_operation(jsonb),public.kitchen_comparison(date,date) to authenticated;
notify pgrst,'reload schema';
commit;
