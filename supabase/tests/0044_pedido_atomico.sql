begin;
do $$
declare
  header jsonb := '{"origin":"WEB","status":"PENDIENTE","customer_name":"Prueba","customer_phone":"","customer_address":"","delivery_type":"DOMICILIO","payment_method":"EFECTIVO","delivery_fee":6000,"delivery_fee_retained":false,"subtotal":30000,"final_adjustment":0,"total":36000,"notes":""}';
  lines jsonb := '[{"productName":"Prueba","unitPrice":30000,"quantity":1,"addons":[]}]';
  attempt uuid := gen_random_uuid();
  failed_attempt uuid := gen_random_uuid();
  driver uuid;
  first_result jsonb;
  order_id_test uuid;
begin
  first_result := save_order(header,lines,null,attempt);
  assert first_result = save_order(header,lines,null,attempt);
  order_id_test := (first_result->>'orderId')::uuid;
  assert (select count(*)=1 from order_items where order_id=order_id_test);
  begin
    perform save_order(header,lines || '[{"productName":"Inválido","unitPrice":1,"quantity":0,"addons":[]}]'::jsonb,null,failed_attempt);
    raise exception 'Se aceptó una línea inválida';
  exception when check_violation then
    assert not exists(select 1 from orders where checkout_attempt=failed_attempt);
  end;
  insert into couriers(name) values ('Prueba de turno') returning id into driver;
  perform assign_courier(order_id_test,driver,false,null);
  perform change_order_status(order_id_test,'CONFIRMADO');
  perform change_order_status(order_id_test,'EN_PREPARACION');
  perform change_order_status(order_id_test,'LISTO');
  perform change_order_status(order_id_test,'EN_CAMINO');
  perform record_courier_delivery(order_id_test,driver,30000,6000,6000,null);
  perform close_operating_day((now() at time zone 'America/Bogota')::date,null);
  assert not exists(select 1 from courier_deliveries where order_id=order_id_test);
  perform prepare_courier_settlements((now() at time zone 'America/Bogota')::date);
  assert exists(select 1 from courier_deliveries where order_id=order_id_test and rate=6000 and fee_paid=6000 and cash=30000);
end;
$$;
rollback;
