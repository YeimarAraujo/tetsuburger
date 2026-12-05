begin;
do $$
declare
  account_one uuid := gen_random_uuid();
  account_two uuid := gen_random_uuid();
  driver uuid;
  pedido uuid;
  job uuid;
  current_version integer;
  cutoff date := (now() at time zone 'America/Bogota')::date;
begin
  assert not has_function_privilege('authenticated', 'public.driver_change_delivery(uuid,uuid,integer,boolean)', 'EXECUTE');
  assert not has_function_privilege('anon', 'public.publish_delivery_offer(uuid,boolean)', 'EXECUTE');
  insert into auth.users(id) values (account_one),(account_two);
  insert into public.couriers(name,auth_user_id,available) values ('Interno uno',account_one,true) returning id into driver;
  insert into public.couriers(name,auth_user_id,available) values ('Interno dos',account_two,true);
  update public.settings set value = 'true' where key in ('delivery_module_enabled','delivery_driver_app_enabled');

  insert into public.orders(status,delivery_type,delivery_fee,subtotal,total,payment_method)
    values ('LISTO','DOMICILIO',7000,30000,37000,'TRANSFERENCIA') returning id into pedido;
  perform public.publish_delivery_offer(pedido,true);
  perform public.publish_delivery_offer(pedido,true);
  select id,version into strict job,current_version from public.delivery_assignments where order_id=pedido and status='OFFERED';

  perform public.driver_change_delivery(job,account_one,current_version,false);
  perform public.driver_change_delivery(job,account_one,current_version,false);
  assert (select courier_id=driver and courier_rate=7000 and not delivery_offer_open from public.orders where id=pedido);
  begin
    perform public.driver_change_delivery(job,account_two,current_version,false);
    raise exception 'La segunda aceptación debería fallar' using errcode='23514';
  exception when raise_exception then
    assert sqlerrm = 'DELIVERY_ALREADY_ASSIGNED';
  end;
  select version into current_version from public.delivery_assignments where id=job;
  perform public.change_order_status(pedido,'EN_CAMINO');
  update public.settings set value = 'false' where key='delivery_driver_app_enabled';
  perform public.driver_change_delivery(job,account_one,current_version,true);
  perform public.driver_change_delivery(job,account_one,current_version,true);
  assert (select status='COMPLETED' from public.delivery_assignments where id=job);
  assert (select status='ENTREGADO' and courier_cash=0 from public.orders where id=pedido);
  assert (select sum(amount)=7000 from public.caja_movements where ref_type='courier_cash' and ref_id=pedido::text);
  perform public.prepare_courier_settlements(cutoff);
  perform public.prepare_courier_settlements(cutoff);
  assert (select count(*)=1 and sum(rate)=7000 from public.courier_deliveries where order_id=pedido);
end;
$$;
rollback;
