-- Ejecutar con las migraciones aplicadas en una base de datos local.
begin;
do $$
declare
  account uuid := gen_random_uuid();
  driver uuid;
  job uuid;
  pedido uuid;
  version_before integer;
  device uuid;
begin
  update settings set value = 'true'::jsonb
    where key in ('delivery_module_enabled', 'delivery_live_tracking_enabled', 'delivery_push_enabled');
  insert into auth.users(id) values(account);
  insert into couriers(name,auth_user_id,available)
    values ('Prueba GPS',account,true) returning id into driver;
  insert into delivery_devices(courier_id,token)
    values(driver,'token-local-sin-envio-012345') returning id into device;
  insert into orders(status,delivery_type,subtotal,delivery_fee,total,courier_id,customer_address)
    values ('LISTO','DOMICILIO',30000,6000,36000,driver,'Dirección reservada')
    returning id into pedido;
  select id,version into strict job,version_before from delivery_assignments where order_id = pedido;
  assert exists (select 1 from delivery_notification_outbox
    where assignment_id = job and device_id = device and kind = 'ASSIGNED' and attempts = 0);
  assert exists (select 1 from claim_delivery_notification_batch() where assignment_id = job and attempts = 1);
  assert not exists (select 1 from claim_delivery_notification_batch() where assignment_id = job);
  assert record_delivery_location(job,driver,version_before,10,-73,12,null,null,now()) = 'STALE_ASSIGNMENT';

  perform change_order_status(pedido,'EN_CAMINO');
  assert record_delivery_location(job,driver,version_before,10,-73,12,null,null,now() - interval '3 minutes') = 'STALE_LOCATION';
  assert record_delivery_location(job,driver,version_before,10,-73,12,null,null,now()) = 'RECORDED';
  assert record_delivery_location(job,driver,version_before,11,-73,12,null,null,now() - interval '1 second') = 'LOCATION_IGNORED';
  assert (select latitude = 10 from delivery_latest_locations where assignment_id = job);
  update settings set value = 'false'::jsonb where key = 'delivery_live_tracking_enabled';
  assert not exists (select 1 from delivery_latest_locations where assignment_id = job);
  assert record_delivery_location(job,driver,version_before,10,-73,12,null,null,now()) = 'TRACKING_DISABLED';
  update settings set value = 'true'::jsonb where key = 'delivery_live_tracking_enabled';
  update orders set status = 'CANCELADO' where id = pedido;
  assert record_delivery_location(job,driver,version_before,10,-73,12,null,null,now()) = 'STALE_ASSIGNMENT';
  assert exists (select 1 from delivery_notification_outbox where assignment_id = job and kind = 'CANCELLED');
end;
$$;
rollback;
