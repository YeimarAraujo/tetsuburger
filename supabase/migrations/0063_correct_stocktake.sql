begin;
-- A null token computes a preview only. Applying it requires the same locked inputs.
create or replace function public.correct_stocktake(p_key text,p_item uuid,p_quantity numeric,p_reason text,p_token text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 s public.settings%rowtype;
 i public.inventory_items%rowtype;
 original jsonb;
 l jsonb;
 idx integer;
 lines jsonb;
 delta numeric;
 expected numeric;
 counted numeric;
 food numeric;
 origin timestamptz;
 manual_at timestamptz;
 stop_at text;
 changes jsonb:='[]';
 entry jsonb;
 result jsonb;
 revision text;
begin
 if public.is_staff() is not true or auth.uid() is null then raise exception 'Acceso denegado';end if;
 if p_key is null or p_key !~ '^stocktake:[0-9]{4}-[0-9]{2}-[0-9]{2}:(opening|quick|closing)$'
 or p_quantity is null or p_quantity not between 0 and 999999999.999 or p_quantity<>round(p_quantity,3)
 or coalesce(length(trim(p_reason)),0) not between 3 and 200 then raise exception 'Revisa el conteo, la cantidad y el motivo.'; end if;
 perform pg_advisory_xact_lock(hashtext('tetsu-stocktake'));
 select * into i from public.inventory_items where id=p_item for update;
 if not found then raise exception 'No se encontró el insumo.';end if;
 select value into original from public.settings where key=p_key and not is_public for update;
 origin:=(original->>'at')::timestamptz;
 if origin is null then raise exception 'No se encontró el conteo confirmado.';end if;
 select min(created_at) into manual_at from public.inventory_movements
 where inventory_item_id=p_item and movement_type='AJUSTE' and created_at>origin
 and reference not like 'Conteo físico · %' and reference not like 'Corrección stocktake:%';
 for s in select * from public.settings where not is_public and key like 'stocktake:%'
   and (value->>'at')::timestamptz>=origin order by (value->>'at')::timestamptz,key for update loop
   if manual_at is not null and (s.value->>'at')::timestamptz>manual_at then exit;end if;
   lines:=s.value->'lines';
   select elem,(n-1)::integer into l,idx from jsonb_array_elements(lines) with ordinality as t(elem,n) where elem->>'id'=p_item::text;
   if not found then
     if s.key=p_key then raise exception 'El insumo no pertenece a ese conteo.';end if;
     continue;
   end if;
   if l->>'unit' is distinct from i.unit::text then raise exception 'La unidad cambió. Revisa la ficha del insumo.';end if;
   expected:=(l->>'expected')::numeric;
   counted:=(l->>'counted')::numeric;
   if s.key=p_key then
     if l->>'physical'='false' then raise exception 'Esta cantidad era teórica. Corrige el conteo físico anterior.';end if;
     delta:=p_quantity-counted;
     if delta=0 then raise exception 'La cantidad es igual a la confirmada.';end if;
     counted:=p_quantity;
   else
     expected:=expected+delta;
     if l->>'physical'='false' then counted:=counted+delta;
     else stop_at:=s.key;end if;
   end if;
   if expected<0 or counted<0 then raise exception 'La corrección dejaría un saldo negativo el %.',split_part(s.key,':',2);end if;
   lines:=jsonb_set(lines,array[idx::text],l||jsonb_build_object('counted',counted,'expected',expected,'difference',counted-expected));
   select case when bool_or(x->>'category' is null or (public.tetsu_food(x->>'category') and (x->>'counted')::numeric>0 and coalesce((x->>'cost')::numeric,0)<=0)) then null
   else round(coalesce(sum((x->>'counted')::numeric*(x->>'cost')::numeric) filter(where public.tetsu_food(x->>'category')),0),2) end
   into food from jsonb_array_elements(lines) x;
   changes:=changes||jsonb_build_array(jsonb_build_object('key',s.key,'revision',md5(s.value::text),'line',lines->idx,'idx',idx,'food',food));
   exit when stop_at is not null;
 end loop;
 if delta is null then raise exception 'Conteo incompleto.';end if;
 if stop_at is null and manual_at is not null then stop_at:='manual';end if;
 if stop_at is null and i.current_stock+delta not between 0 and 999999999.999 then raise exception 'La existencia actual quedaría fuera de rango. Revisa las salidas posteriores.';end if;
 result:=jsonb_build_object('before',p_quantity-delta,'after',p_quantity,'stock',i.current_stock,'next',i.current_stock+case when stop_at is null then delta else 0 end,
 'stop',stop_at,'food',changes->0->'food','oldFood',original->'food','affected',jsonb_array_length(changes));
 revision:=md5(jsonb_build_array(result,changes,p_item,p_reason,i.updated_at)::text);
 if p_token is null then return result||jsonb_build_object('token',revision);end if;
 if revision<>p_token then raise exception 'Los datos cambiaron. Vuelve a revisar el impacto.';end if;
 for entry in select * from jsonb_array_elements(changes) loop
   update public.settings set value=jsonb_set(value,array['lines',entry->>'idx'],entry->'line')
    ||jsonb_build_object('food',entry->'food')
    ||case when key=p_key then jsonb_build_object('corrections',coalesce(value->'corrections','[]'::jsonb)||jsonb_build_array(
       result||jsonb_build_object('item',p_item,'reason',trim(p_reason),'actor',auth.uid(),'at',clock_timestamp())))
       else '{}'::jsonb end,updated_by=auth.uid()
    where key=entry->>'key' and not is_public;
   if not found then raise exception 'No se pudo actualizar el conteo.';end if;
 end loop;
 if stop_at is null then
   update public.inventory_items set current_stock=current_stock+delta where id=p_item;
   if not found then raise exception 'No se pudo ajustar el insumo.';end if;
   insert into public.inventory_movements(inventory_item_id,movement_type,quantity,reference,created_by)
   values(p_item,'AJUSTE',delta,'Corrección '||p_key||' · '||trim(p_reason),auth.uid());
 end if;
 return result;
end $$;
revoke all on function public.correct_stocktake(text,uuid,numeric,text,text) from public,anon;
grant execute on function public.correct_stocktake(text,uuid,numeric,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
