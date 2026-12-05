begin;
do $$
declare
  header jsonb := '{"origin":"WEB","status":"PENDIENTE","customer_name":"Prueba","customer_phone":"","customer_address":"Dirección de prueba","delivery_type":"DOMICILIO","payment_method":"EFECTIVO","delivery_fee_retained":false,"subtotal":30000,"final_adjustment":0,"notes":""}';
  lines jsonb := '[{"productName":"Prueba","unitPrice":30000,"quantity":1,"addons":[]}]';
  session_key text := repeat('a',64);
  address_key text := repeat('b',64);
  attempt uuid := gen_random_uuid();
  failed_attempt uuid := gen_random_uuid();
  priced_id uuid;
  manual_id uuid;
  promo_id uuid;
  expired_id uuid;
  first_result jsonb;
begin
  insert into delivery_quotes(session_hash,address_hash,status,fee,expires_at)
    values(session_key,address_key,'QUOTED',6500,now()+interval '10 minutes') returning id into priced_id;
  insert into delivery_quotes(session_hash,address_hash,status,expires_at)
    values(session_key,address_key,'MANUAL_REQUIRED',now()+interval '10 minutes') returning id into manual_id;
  insert into delivery_quotes(session_hash,address_hash,status,fee,expires_at)
    values(session_key,address_key,'QUOTED',7000,now()+interval '10 minutes') returning id into promo_id;
  insert into delivery_quotes(session_hash,address_hash,status,fee,created_at,expires_at)
    values(session_key,address_key,'QUOTED',6000,now()-interval '20 minutes',now()-interval '10 minutes') returning id into expired_id;

  begin
    perform save_quoted_order(header,lines,null,failed_attempt,priced_id,session_key,repeat('c',64));
    raise exception 'Se aceptó una dirección distinta a la cotizada';
  exception when raise_exception then
    if sqlerrm <> 'Cotiza el domicilio de nuevo antes de confirmar.' then raise; end if;
  end;

  begin
    perform save_quoted_order(header,lines,null,failed_attempt,expired_id,session_key,address_key);
    raise exception 'Se aceptó una cotización vencida';
  exception when raise_exception then
    if sqlerrm <> 'Cotiza el domicilio de nuevo antes de confirmar.' then raise; end if;
  end;

  first_result := save_quoted_order(header || '{"delivery_fee":1}',lines,null,attempt,priced_id,session_key,address_key);
  assert (first_result->>'total')::numeric = 36500;
  assert first_result = save_quoted_order(header,lines,null,attempt,priced_id,session_key,address_key);
  assert exists (select 1 from delivery_quotes where id = priced_id and status = 'CONSUMED'
    and order_id = (first_result->>'orderId')::uuid);
  begin
    perform save_quoted_order(header,lines,null,failed_attempt,priced_id,session_key,address_key);
    raise exception 'Una cotización generó dos pedidos';
  exception when raise_exception then
    if sqlerrm <> 'Cotiza el domicilio de nuevo antes de confirmar.' then raise; end if;
  end;

  begin
    perform save_quoted_order(header,'[]',null,failed_attempt,manual_id,session_key,address_key);
    raise exception 'Se registró un pedido vacío';
  exception when raise_exception then
    if sqlerrm <> 'El carrito está vacío' then raise; end if;
    assert exists (select 1 from delivery_quotes where id = manual_id and order_id is null);
    assert not exists (select 1 from orders where checkout_attempt = failed_attempt);
  end;

  perform save_quoted_order(header,lines,null,failed_attempt,manual_id,session_key,address_key);
  assert exists (select 1 from orders where checkout_attempt = failed_attempt and delivery_fee_pending and total = 30000);

  perform save_quoted_order(header || '{"free_delivery":true}',lines,null,gen_random_uuid(),promo_id,session_key,address_key);
  assert exists (
    select 1 from orders o join delivery_quotes q on q.order_id = o.id
    where q.id = promo_id and o.free_delivery and o.delivery_fee = 0 and o.delivery_subsidy = 7000
  );
end;
$$;
rollback;
