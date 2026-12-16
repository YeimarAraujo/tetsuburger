begin;
create table public.staff_meals (
 id uuid primary key, created_by uuid not null, created_at timestamptz not null default now(),
 service_day date not null, employee text not null, shift text not null,
 product text not null, portions int not null, note text, cost numeric not null,
 request jsonb not null, snapshot jsonb not null
);
alter table public.staff_meals enable row level security;
revoke all on public.staff_meals from public,anon,authenticated;
grant select on public.staff_meals to authenticated;
create policy staff_read on public.staff_meals for select to authenticated using (public.is_staff());

-- Without a snapshot this returns a quote only. Confirmation rechecks the recipe under lock.
create function public.staff_meal(p jsonb, expected jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid();
 token uuid:=(p->>'id')::uuid;
 pid uuid:=(p->>'product')::uuid;
 qty int:=(p->>'portions')::int;
 today date:=(now() at time zone 'America/Bogota')::date;
 extras uuid[]:=array(select jsonb_array_elements_text(p->'extras')::uuid);
 oldrow public.staff_meals;
 title text;
 names jsonb;
 lines jsonb:='[]';
 total numeric:=0;
 quote jsonb;
 r record;
begin
 if uid is null or public.is_staff() is not true then raise exception 'Acceso restringido'; end if;
 perform pg_advisory_xact_lock(hashtext('tetsu-stocktake'));
 select * into oldrow from public.staff_meals where id=token;
 if found then
   if oldrow.created_by=uid and oldrow.request=p then return oldrow.snapshot; end if;
   raise exception 'Registro ya utilizado';
 end if;
 if token is null or qty is null or qty not between 1 and 50
 or coalesce(length(trim(p->>'employee')),0) not between 1 and 80
 or coalesce(p->>'shift','') not in ('Mañana','Tarde','Noche')
 or length(p->>'note')>300 or (p->>'day')::date is distinct from today
 or cardinality(extras)>25 then raise exception 'Verifica fecha, turno, nombre y porciones'; end if;
 if exists(select from public.settings where key in ('stocktake:'||today||':closing','stocktake:'||today||':quick'))
 then raise exception 'El día ya tiene cierre. Revisa el conteo antes de hacer ajustes.'; end if;
 select name into title from public.products where id=pid and is_active;
 if title is null then raise exception 'Producto no disponible'; end if;
 select jsonb_agg(name order by id) into names from public.addons where id=any(extras) and is_active;
 if coalesce(jsonb_array_length(names),0)<>cardinality(extras) then raise exception 'Verifica las adiciones'; end if;
 for r in
   with parts as (
     select inventory_item_id,quantity,product_id as source from public.product_consumptions where product_id=pid
     union all select inventory_item_id,quantity,addon_id from public.addon_consumptions where addon_id=any(extras)
   ), recipe as (
     select inventory_item_id,sum(quantity)*qty as needed from parts
     where (select count(distinct source) from parts)=1+cardinality(extras)
     group by inventory_item_id
   )
   select i.*,recipe.needed from public.inventory_items i join recipe on i.id=recipe.inventory_item_id
   order by i.id for update of i
 loop
   if not r.is_active or coalesce(r.cost,0)<=0 or r.purchase_category is null or r.needed<=0 then
     raise exception 'Revisa estado, categoría y costo de %',r.name;
   end if;
   if r.current_stock<r.needed then raise exception 'Falta stock de % · necesitas % % y hay %',r.name,r.needed,r.unit,r.current_stock; end if;
   lines:=lines||jsonb_build_object('id',r.id,'name',r.name,'quantity',r.needed,'unit',r.unit,'cost',round(r.needed*r.cost,2),'food',public.tetsu_food(r.purchase_category));
   total:=total+round(r.needed*r.cost,2);
 end loop;
 if lines='[]'::jsonb then raise exception 'Completa la receta del producto y sus adiciones en Productos'; end if;
 quote:=jsonb_build_object('lines',lines,'cost',total,'product',title,'addons',names,'request',p);
 if expected is null then return quote; end if;
 if expected<>quote then raise exception 'Cambió la receta o el costo. Vuelve a revisar.'; end if;
 insert into public.staff_meals(id,created_by,service_day,employee,shift,product,portions,note,cost,request,snapshot)
 values(token,uid,today,trim(p->>'employee'),p->>'shift',title,qty,p->>'note',total,p,quote);
 for r in select * from jsonb_to_recordset(lines) as l(id uuid,quantity numeric,cost numeric,food boolean)
 loop
   update public.inventory_items set current_stock=current_stock-r.quantity where id=r.id;
   insert into public.inventory_movements(inventory_item_id,movement_type,quantity,reference,created_by,loss_reason,loss_value,food_loss)
   values(r.id,'SALIDA',r.quantity,'Equipo · '||title||' · '||token,uid,'Consumo de personal',r.cost,r.food);
 end loop;
 return quote;
end $$;
revoke execute on function public.staff_meal(jsonb,jsonb) from public,anon;
grant execute on function public.staff_meal(jsonb,jsonb) to authenticated;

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
    'staff',coalesce(sum(loss_value) filter(where loss_reason='Consumo de personal'),0),
    'courtesy',coalesce(sum(loss_value) filter(where loss_reason='Cortesía'),0),
    'missing', (select count(*) from delivered d where not exists(select 1 from consumption l where l.order_id=d.id)),
    'estimate',exists(select 1 from consumption where recipe_cost is null or food_component is null),
    'theory',case when exists(select 1 from consumption where edible is null or (edible and coalesce(recipe_cost,fallback_cost)<=0))
      then null else (select round(sum(quantity*coalesce(recipe_cost,fallback_cost)),2) from consumption where edible) end,
    'loss',coalesce(sum(loss_value),0)
  ) from public.inventory_movements where food_loss
      and created_at>=first_day::timestamp at time zone 'America/Bogota'
      and created_at<(last_day+1)::timestamp at time zone 'America/Bogota'
  having public.is_staff()
$$;
revoke execute on function public.kitchen_comparison(date,date) from public,anon;
grant execute on function public.kitchen_comparison(date,date) to authenticated;
notify pgrst,'reload schema';
commit;
