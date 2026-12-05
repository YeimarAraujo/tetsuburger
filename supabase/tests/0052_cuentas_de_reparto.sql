begin;
do $$
declare
  driver uuid;
  account uuid := gen_random_uuid();
  second_account uuid := gen_random_uuid();
  registered uuid := gen_random_uuid();
  registered_account uuid := gen_random_uuid();
  order_id uuid;
begin
  insert into public.couriers(name) values ('Alta de prueba') returning id into driver;
  assert public.courier_account_ready(driver);
  assert not has_function_privilege('authenticated', 'public.courier_account_ready(uuid)', 'EXECUTE');

  insert into auth.users(id, raw_app_meta_data) values (account, '{"provider":"email"}');
  assert (select auth_user_id is null from public.couriers where id = driver);
  update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('tetsu_new_courier_id',driver)
    where id = account;
  assert (select auth_user_id = account and not available from public.couriers where id = driver);
  assert not public.courier_account_ready(driver);
  update auth.users set raw_app_meta_data = raw_app_meta_data || '{"new_claim":true}' where id = account;

  begin
    insert into auth.users(id) values (second_account);
    update auth.users set raw_app_meta_data = jsonb_build_object('tetsu_new_courier_id',driver) where id = second_account;
    raise exception 'Se permitió reemplazar una cuenta vinculada' using errcode = '23514';
  exception when raise_exception then
    assert sqlerrm = 'COURIER_ACCOUNT_UNAVAILABLE';
  end;
  assert not exists (select 1 from auth.users where id = second_account);
  assert (select auth_user_id = account from public.couriers where id = driver);

  assert public.courier_account_ready(null);
  insert into auth.users(id, raw_user_meta_data) values (registered_account,
    '{"tetsu_courier_name":"Desde el panel","tetsu_courier_phone":"3000000000"}');
  update auth.users set raw_app_meta_data = jsonb_build_object(
    'tetsu_new_courier_id', registered, 'tetsu_register_courier', true) where id = registered_account;
  assert (select auth_user_id = registered_account and name = 'Desde el panel' and phone = '3000000000'
    from public.couriers where id = registered);
  insert into public.orders(status,delivery_type,delivery_fee,subtotal,total,payment_method,courier_id)
    values ('LISTO','DOMICILIO',7000,22000,29000,'EFECTIVO',registered) returning id into order_id;
  perform public.change_order_status(order_id,'EN_CAMINO');
  perform public.record_courier_delivery(order_id,registered,0,0,7000,null);
  assert (select courier_cash = 0 and courier_fee_paid = 0 and courier_rate = 7000
    from public.orders where id = order_id);
  assert (select sum(amount) = 29000 from public.caja_movements
    where ref_id = order_id::text and ref_type in ('order','courier_cash') and metodo = 'EFECTIVO');
end;
$$;
rollback;
