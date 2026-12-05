begin;
alter table public.orders add column checkout_attempt uuid unique;

create function public.save_order(p_header jsonb, p_lines jsonb, p_gift jsonb, p_attempt uuid)
returns jsonb language plpgsql set search_path = public as $$
declare
  h orders%rowtype;
  saved orders%rowtype;
  line jsonb;
  item_id uuid;
  gifts jsonb := '[]';
begin
  if p_attempt is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_attempt::text, 0));
    select * into saved from orders where checkout_attempt = p_attempt;
    if found then
      select coalesce(jsonb_agg(product_name),'[]') into gifts from order_items where order_id=saved.id and is_gift;
      return jsonb_build_object('orderId',saved.id,'orderNumber',saved.order_number,
        'confirmationToken',saved.confirmation_token,'giftsSaved',gifts,'total',saved.total);
    end if;
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines)=0 then
    raise exception 'El carrito está vacío';
  end if;
  h := jsonb_populate_record(null::orders,p_header);
  insert into orders(origin,status,customer_name,customer_phone,customer_address,delivery_type,
    courier_id,courier_external,payment_method,cash_amount,transfer_amount,delivery_fee,
    delivery_fee_pending,delivery_subsidy,free_delivery,delivery_fee_retained,subtotal,
    final_adjustment,total,notes,created_by,confirmed_at,accepted_terms_at,policy_version,checkout_attempt)
  values(h.origin,h.status,h.customer_name,h.customer_phone,h.customer_address,h.delivery_type,
    h.courier_id,coalesce(h.courier_external,false),h.payment_method,h.cash_amount,h.transfer_amount,h.delivery_fee,
    coalesce(h.delivery_fee_pending,false),h.delivery_subsidy,coalesce(h.free_delivery,false),h.delivery_fee_retained,h.subtotal,
    h.final_adjustment,h.total,h.notes,h.created_by,h.confirmed_at,h.accepted_terms_at,h.policy_version,p_attempt)
  returning * into saved;
  for line in select * from jsonb_array_elements(p_lines) loop
    insert into order_items(order_id,product_id,product_name,unit_price,quantity)
      values(saved.id,(line->>'productId')::uuid,line->>'productName',(line->>'unitPrice')::numeric,(line->>'quantity')::int)
      returning id into item_id;
    insert into order_item_addons(order_item_id,addon_id,addon_name,addon_price,quantity,target,components_qty)
      select item_id,(a->>'id')::uuid,a->>'name',(a->>'price')::numeric,coalesce((a->>'quantity')::int,1),
        a->>'target',case when a->>'target'='EACH' then coalesce((a->>'components')::int,1) end
      from jsonb_array_elements(line->'addons') a;
  end loop;
  if p_gift is not null then
    insert into order_items(order_id,product_id,product_name,unit_price,quantity,is_gift)
      values(saved.id,(p_gift->>'productId')::uuid,p_gift->>'productName',0,1,true);
    gifts := jsonb_build_array(p_gift->>'productName');
  end if;
  return jsonb_build_object('orderId',saved.id,'orderNumber',saved.order_number,
    'confirmationToken',saved.confirmation_token,'giftsSaved',gifts,'total',saved.total);
end;
$$;
revoke all on function public.save_order(jsonb,jsonb,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.save_order(jsonb,jsonb,jsonb,uuid) to service_role;
commit;
