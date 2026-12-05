-- Ejecutar en una base local con las migraciones aplicadas. Todo se revierte.
begin;
do $$
declare
  driver uuid;
  pedido uuid;
  token uuid;
  first_day date := date '2005-01-01';
  result daily_closings%rowtype;
begin
  insert into couriers(name) values ('Prueba de corte') returning id into driver;
  insert into orders(status,delivery_type,delivery_fee_pending,subtotal,total,courier_id,created_at)
  values ('LISTO','DOMICILIO',true,30000,30000,driver,'2005-01-01 23:55-05') returning id,confirmation_token into pedido,token;
  assert (get_order_confirmation(token)->>'delivery_fee_pending')::boolean;
  begin
    perform change_order_status(pedido,'EN_CAMINO');
    raise exception 'Se permitió despachar sin acordar el cobro' using errcode='23514';
  exception when raise_exception then
    assert sqlerrm like 'Confirma el valor%';
  end;
  update orders set delivery_fee_pending=false,delivery_fee=6000,total=36000 where id=pedido;
  assert (select courier_rate=6000 from orders where id=pedido);
  assert (get_order_confirmation(token)->>'total')::numeric=36000;
  perform change_order_status(pedido,'EN_CAMINO');
  perform close_operating_day(first_day,null);
  perform record_courier_delivery(pedido,driver,30000,6000,6000,null);
  update orders set delivered_at='2005-01-02 00:10-05' where id=pedido;
  insert into orders(status,delivery_type,free_delivery,subtotal,total,courier_id)
  values ('LISTO','DOMICILIO',true,30000,30000,driver) returning id into pedido;
  update orders set delivery_subsidy=7000 where id=pedido;
  perform change_order_status(pedido,'EN_CAMINO');
  perform record_courier_delivery(pedido,driver,30000,0,7000,null);
  update orders set delivered_at='2005-01-02 00:11-05' where id=pedido;
  perform close_operating_day(first_day+1,null);
  assert (select sales_total=0 from daily_closings where closing_date=first_day);
  select * into strict result from daily_closings where closing_date=first_day+1;
  assert result.sales_total=60000 and result.orders_count=2;
  assert result.expenses_total=0 and result.estimated_profit=60000;
  assert not exists (select 1 from courier_settlements where courier_id=driver);
  perform prepare_courier_settlements(first_day);
  assert not exists (select 1 from courier_settlements where courier_id=driver);
  perform prepare_courier_settlements(first_day+1);
  perform prepare_courier_settlements(first_day+1);
  assert (select count(*)=2 from courier_deliveries d join courier_settlements s on s.id=d.settlement_id where s.courier_id=driver);
  assert (select sum(rate-fee_paid)=7000 from courier_deliveries d join courier_settlements s on s.id=d.settlement_id where s.courier_id=driver);
end;
$$;
rollback;
