begin;
create table public.staff_meal_templates (
 id uuid primary key default gen_random_uuid(),
 title text not null check(length(trim(title)) between 1 and 80),
 portions integer not null check(portions between 1 and 50),
 ingredients jsonb not null check(jsonb_typeof(ingredients)='array' and jsonb_array_length(ingredients) between 1 and 50),
 revision uuid not null default gen_random_uuid(),
 updated_by uuid not null,
 updated_at timestamptz not null default now()
);
create unique index staff_meal_title on public.staff_meal_templates(lower(trim(title)));
alter table public.staff_meal_templates enable row level security;
revoke all on public.staff_meal_templates from public,anon,authenticated;
grant select on public.staff_meal_templates to authenticated;
grant select,insert,update,delete on public.staff_meal_templates to service_role;
create policy staff_read on public.staff_meal_templates for select to authenticated using(public.is_staff());

-- Keep freight out of the unit price, recipe cost and net food purchases.
insert into public.expense_categories(name,included_in_product_cost)
values('Domicilios de compras',false) on conflict(name) do nothing;
alter table public.production_records add column freight_expense_id uuid unique references public.expenses(id) on delete restrict;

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
  freight numeric:=coalesce((p->>'freight')::numeric,0);
  freight_id uuid;
  chosen jsonb;
  priced numeric;
  next_cost numeric;
  prior_price numeric;
  receipt jsonb;
  reason text:=p->>'loss_reason';
  day_key text;
  today date:=(now() at time zone 'America/Bogota')::date;
  snapshot jsonb:='[]';
  line jsonb;
  target numeric;
  food_total numeric:=0;
  valid boolean:=true;
  quick boolean:=coalesce(p->>'phase'='quick',false);
  physical boolean;
  verified integer:=0;
begin
  if public.is_staff() is not true then raise exception 'Acceso denegado'; end if;
  if kind='count' then
    if (p->>'day')::date is distinct from today or coalesce(p->>'phase','') not in ('opening','closing','quick') then
      raise exception 'Revisa la fecha del conteo';
    end if;
    day_key:='stocktake:'||today||':'||(p->>'phase');
    perform pg_advisory_xact_lock(hashtext('tetsu-stocktake'));
    if exists(select 1 from public.settings where key=day_key or key='stocktake:'||today||':closing'
      or ((p->>'phase')='opening' and key='stocktake:'||today||':quick')) then
      raise exception 'Este conteo ya se cerró';
    end if;
    if quick and not exists(select 1 from public.settings where not is_public and key like 'stocktake:%'
      and (key like '%:opening' or key like '%:closing')) then
      raise exception 'Primero realiza un conteo completo';
    end if;
    for i in select * from public.inventory_items where is_active order by id for update loop
      physical:=not quick or coalesce(i.daily_count,coalesce(i.purchase_category in ('protein','bakery','dairy'),false) or lower(trim(i.name))='papas');
      if physical then
      verified:=verified+1;
      line:=p->'lines'->i.id::text;
      if line->>'pack_revision' is not null and not exists(
        select from public.inventory_pack_profiles where inventory_item_id=i.id and revision=(line->>'pack_revision')::uuid
      ) then raise exception 'Cambió la presentación de %. Vuelve a contar.',i.name; end if;
      target:=(line->>'quantity')::numeric;
      if target is null or target<0 or target>999999999.999 or target<>round(target,3)
        or (line->>'version')::timestamptz is distinct from i.updated_at
        or (line->>'expected')::numeric is distinct from i.current_stock then
        raise exception 'Cambió el inventario. Actualiza y vuelve a contar %',i.name;
      end if;
      else
        target:=i.current_stock;
      end if;
      if i.purchase_category is null or (public.tetsu_food(i.purchase_category) and target>0 and i.cost<=0) then valid:=false; end if;
      if public.tetsu_food(i.purchase_category) then food_total:=food_total+target*i.cost; end if;
      delta:=target-i.current_stock;
      snapshot:=snapshot||jsonb_build_array(jsonb_build_object('id',i.id,'name',i.name,'unit',i.unit,'category',i.purchase_category,
        'physical',physical,'counted',target,'expected',i.current_stock,'cost',i.cost,'difference',delta));
      if delta<>0 then
        update public.inventory_items set current_stock=target where id=i.id;
        insert into public.inventory_movements(inventory_item_id,movement_type,quantity,reference,created_by)
          values(i.id,'AJUSTE',delta,'Conteo físico · '||i.current_stock||' → '||target,auth.uid());
      end if;
    end loop;
    if verified=0 or verified<>(select count(*) from jsonb_object_keys(p->'lines')) then
      raise exception 'Actualiza la lista de insumos';
    end if;
    insert into public.settings(key,value,is_public,updated_by) values(day_key,jsonb_build_object(
      'lines',snapshot,'verified',verified,'partial',quick,'food',case when valid then round(food_total,2) end,'at',clock_timestamp()),false,auth.uid());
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
    if unit_price<>round(unit_price,2) then raise exception 'Usa hasta dos decimales en el precio'; end if;
    if p->>'pack_id' is not null then
      -- Resolve the selected revision once and freeze it in the receipt.
      select entry into chosen from public.inventory_pack_profiles profile
        cross join lateral jsonb_array_elements(profile.packs) entry
        where profile.inventory_item_id=id_item and profile.revision=(p->>'revision')::uuid
        and entry->>'id'=p->>'pack_id';
      if chosen is null or chosen->>'name' is distinct from p->>'unit'
        or (chosen->>'factor')::numeric is distinct from factor or q<>trunc(q) then
        raise exception 'La presentación cambió o la cantidad no es entera. Vuelve a seleccionar el insumo.';
      end if;
      if unit_price<=0 then raise exception 'Indica el precio por presentación'; end if;
    end if;
    total:=round(q*unit_price,2);
    if id_item is not null then
      priced:=round(unit_price/factor,6);
      next_cost:=case when unit_price<=0 then i.cost
        when i.current_stock>0 and i.cost>0 then round((i.current_stock*i.cost+total)/(i.current_stock+q*factor),2)
        else round(unit_price/factor,2) end;
      select (r.purchase_snapshot->>'price')::numeric into prior_price
        from public.production_records r where r.inventory_item_id=id_item and r.purchase_snapshot is not null
        and (r.purchase_snapshot->>'price')::numeric>0 order by r.created_at desc,r.id desc limit 1;
      receipt:=jsonb_build_object('pack',chosen,'factor',factor,'stockUnit',i.unit,
        'entered',q*factor,'price',priced,'previousPrice',prior_price,'previousCost',i.cost,'cost',next_cost);
    end if;
    if freight<0 or freight>9999999999.99 or freight<>round(freight,2) then raise exception 'Revisa el domicilio de la compra'; end if;
    if freight>0 then
      insert into public.expenses(expense_date,expense_category_id,concept,amount,from_caja,created_by)
      values((p->>'record_date')::date,(select id from public.expense_categories where name='Domicilios de compras' and not included_in_product_cost),
        'Domicilio · '||left(p->>'description',100),freight,(p->>'from_caja')::boolean,auth.uid()) returning id into freight_id;
    end if;
    insert into public.production_records(record_date,inventory_item_id,description,quantity,unit,unit_cost,total_cost,notes,from_caja,purchase_category,created_by,purchase_snapshot,freight_expense_id)
    values((p->>'record_date')::date,id_item,p->>'description',q,p->>'unit',unit_price,total,
      coalesce(p->>'notes','')||case when factor<>1 then ' · 1 '||(p->>'unit')||' = '||factor||' '||i.unit else '' end,
      (p->>'from_caja')::boolean,p->>'purchase_category',auth.uid(),receipt,freight_id) returning id into purchase_id;
    if id_item is not null then
      update public.inventory_items set current_stock=current_stock+q*factor,
        cost=next_cost where id=id_item;
      insert into public.inventory_movements(inventory_item_id,movement_type,quantity,reference,created_by)
        values(id_item,'ENTRADA',q*factor,'Compra: '||(p->>'description'),auth.uid());
    end if;
    if (p->>'from_caja')::boolean and total>0 then
      insert into public.caja_movements(movement_date,tipo,bolsillo,metodo,amount,description,fuente,ref_type,ref_id,created_by)
      values((p->>'record_date')::date,'COMPRA',p->>'bolsillo',p->>'metodo',-total,p->>'description','Compra de materia prima','production',purchase_id::text,auth.uid());
    end if;
    if (p->>'from_caja')::boolean and freight>0 then
      insert into public.caja_movements(movement_date,tipo,bolsillo,metodo,amount,description,fuente,ref_type,ref_id,created_by)
      values((p->>'record_date')::date,'GASTO',p->>'bolsillo',p->>'metodo',-freight,'Domicilio · '||left(p->>'description',100),'Domicilio de compra','expense',freight_id::text,auth.uid());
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

notify pgrst,'reload schema';
commit;
