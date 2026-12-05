-- Ejecutar el archivo completo en una consulta nueva, sin seleccionar fragmentos.
begin;

-- Usa el mismo bloqueo que los cierres y los movimientos de domiciliarios.
select pg_advisory_xact_lock(420042);

-- Agrega el campo también en instalaciones donde la tabla ya existía.
alter table public.courier_deliveries
  add column if not exists fee_paid numeric(12,2)
  check (fee_paid >= 0 and fee_paid <= rate);

-- Conserva los importes ya congelados y recupera únicamente los faltantes.
update public.courier_deliveries as delivery
set fee_paid = orders.courier_fee_paid
from public.orders
where orders.id = delivery.order_id
  and delivery.fee_paid is null;

alter table public.courier_deliveries alter column fee_paid set not null;

notify pgrst, 'reload schema';

commit;
