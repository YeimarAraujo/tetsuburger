begin;
do $$
declare
  pedido uuid;
  driver uuid;
begin
  insert into public.orders(status,delivery_type,delivery_fee,subtotal,total)
    values ('LISTO','DOMICILIO',6000,22000,28000) returning id into pedido;
  perform public.assign_external_delivery(pedido,'Servicio de prueba',7000,null);
  assert (select courier_external and delivery_external_cost=7000 and delivery_fee=6000 and total=28000
    from public.orders where id=pedido);
  insert into public.couriers(name) values ('Reparto interno de prueba') returning id into driver;
  perform public.assign_courier(pedido,driver,false,null);
  assert (select not courier_external and delivery_external_cost is null and courier_rate=6000
    from public.orders where id=pedido);
end;
$$;
rollback;
