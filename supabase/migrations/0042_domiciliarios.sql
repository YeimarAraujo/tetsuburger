begin;

-- La tarifa y el efectivo se congelan por pedido. Las liquidaciones sobreviven
-- a la recreación de un cierre y cada pedido puede pertenecer a una sola.
create table public.couriers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  phone text not null default '',
  active boolean not null default true
);

alter table public.orders
  add column courier_id uuid references public.couriers,
  add column courier_external boolean not null default false,
  add column courier_rate numeric(12,2) check (courier_rate >= 0),
  add column courier_cash numeric(12,2) check (courier_cash >= 0),
  add column courier_fee_paid numeric(12,2) not null default 0 check (courier_fee_paid >= 0 and courier_fee_paid <= coalesce(courier_rate, 0)),
  add constraint order_courier_assignment check (
    (courier_id is null and courier_rate is null and courier_cash is null)
    or (delivery_type = 'DOMICILIO' and courier_id is not null
        and not courier_external and courier_rate is not null)
  ),
  add constraint order_courier_external check (not courier_external or delivery_type = 'DOMICILIO');

create table public.courier_settlements (
  id uuid primary key default gen_random_uuid(),
  closing_date date not null,
  courier_id uuid not null references public.couriers,
  courier_name text not null,
  unique (closing_date, courier_id)
);

create table public.courier_deliveries (
  order_id uuid primary key references public.orders,
  settlement_id uuid not null references public.courier_settlements,
  order_number text not null,
  delivered_at timestamptz not null,
  rate numeric(12,2) not null,
  cash numeric(12,2) not null,
  cash_compras numeric(12,2) not null default 0,
  fee_paid numeric(12,2) not null check (fee_paid >= 0 and fee_paid <= rate)
);

create table public.courier_transactions (
  id uuid primary key,
  settlement_id uuid not null references public.courier_settlements,
  kind text not null check (kind in ('PAGO', 'RENDICION', 'COMPENSACION')),
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('EFECTIVO', 'TRANSFERENCIA')),
  pocket text not null check (pocket in ('COMPRAS', 'GANANCIA')),
  transaction_date date not null,
  created_at timestamptz not null default now(),
  actor uuid references public.profiles on delete set null
);

alter table public.couriers enable row level security;
alter table public.courier_settlements enable row level security;
alter table public.courier_deliveries enable row level security;
alter table public.courier_transactions enable row level security;
create policy staff_read_couriers on public.couriers for select using (public.is_staff());
create policy staff_read_courier_settlements on public.courier_settlements for select using (public.is_staff());
create policy staff_read_courier_deliveries on public.courier_deliveries for select using (public.is_staff());
create policy staff_read_courier_transactions on public.courier_transactions for select using (public.is_staff());
revoke all on public.couriers, public.courier_settlements, public.courier_deliveries, public.courier_transactions from anon, authenticated;
grant select on public.couriers, public.courier_settlements, public.courier_deliveries, public.courier_transactions to authenticated;
grant select, insert, update, delete on public.couriers, public.courier_settlements, public.courier_deliveries, public.courier_transactions to service_role;
create index on public.courier_deliveries (settlement_id);
create index on public.courier_transactions (settlement_id);
create index on public.orders (delivered_at) where courier_id is not null and status = 'ENTREGADO';
create trigger trg_audit_couriers after insert or update or delete on public.couriers
  for each row execute function public.handle_audit();

create function public.initialize_order_courier() returns trigger language plpgsql set search_path = public as $$
begin
  perform 1 from public.couriers where id = new.courier_id and active for share;
  if not found then raise exception 'El domiciliario debe estar activo.'; end if;
  new.courier_rate := new.delivery_fee;
  return new;
end;
$$;

create trigger trg_initialize_order_courier before insert on public.orders
  for each row when (new.courier_id is not null) execute function public.initialize_order_courier();

create function public.assign_courier(p_order uuid, p_courier uuid, p_external boolean, p_actor uuid)
returns void language plpgsql set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_courier public.couriers%rowtype;
begin
  select * into v_order from public.orders where id = p_order for update;
  if not found or v_order.delivery_type <> 'DOMICILIO'
      or v_order.status in ('ENTREGADO', 'CANCELADO') then
    raise exception 'Este pedido no se puede asignar.';
  end if;
  if p_external = (p_courier is not null) then
    raise exception 'Escoge un domiciliario o un servicio externo.';
  end if;
  if p_courier is not null then
    select * into v_courier from public.couriers where id = p_courier for share;
    if not found or not v_courier.active then
      raise exception 'El domiciliario debe estar activo.';
    end if;
  end if;
  perform set_config('app.actor_id', coalesce(p_actor::text, ''), true);
  update public.orders set courier_id = p_courier, courier_external = p_external,
    courier_rate = case when p_courier is not null then delivery_fee end,
    courier_cash = null
  where id = p_order;
  insert into public.audit_logs (user_id, action, table_name, record_id, old_data, new_data)
  values (p_actor, 'UPDATE', 'orders', p_order::text,
    jsonb_build_object('courier_id', v_order.courier_id, 'courier_external', v_order.courier_external,
      'courier_rate', v_order.courier_rate),
    (select jsonb_build_object('courier_id', courier_id, 'courier_external', courier_external,
      'courier_rate', courier_rate)
      from public.orders where id = p_order));
end;
$$;

create function public.sync_courier_fee() returns trigger language plpgsql set search_path = public as $$
begin
  if old.status = 'ENTREGADO' then
    raise exception 'El valor del domicilio ya se registró al confirmar la entrega.';
  end if;
  new.courier_rate := new.delivery_fee;
  return new;
end;
$$;

create trigger trg_sync_courier_fee before update of delivery_fee on public.orders
  for each row when (old.delivery_fee is distinct from new.delivery_fee and new.courier_id is not null)
  execute function public.sync_courier_fee();

create function public.guard_courier_order() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = old.status then return new; end if;
  if old.status = 'ENTREGADO' and exists (
    select 1 from courier_deliveries where order_id = old.id
  ) then
    raise exception 'Esta entrega ya pertenece a una liquidación.';
  end if;
  if old.status = 'ENTREGADO' and new.status <> 'ENTREGADO' then
    new.courier_cash := null;
    new.courier_fee_paid := 0;
  end if;
  if new.delivery_type = 'DOMICILIO' and new.status = 'EN_CAMINO'
      and old.status = 'LISTO' and new.courier_id is null and not new.courier_external then
    raise exception 'Asigna un domiciliario o marca el servicio externo.';
  end if;
  if new.status = 'ENTREGADO' and new.courier_id is not null and new.courier_cash is null then
    raise exception 'Confirma el efectivo recibido por el domiciliario.';
  end if;
  return new;
end;
$$;

create trigger trg_guard_courier_order before update of status on public.orders
  for each row execute function public.guard_courier_order();

create function public.record_courier_delivery(p_order uuid, p_courier uuid, p_cash numeric, p_fee_paid numeric, p_expected_fee numeric, p_actor uuid)
returns void language plpgsql set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_compras numeric;
  v_ganancia numeric;
  v_net numeric;
  v_product_cash numeric;
  v_fee_transfer numeric;
  v_fee_cash numeric;
  v_fee_cash_in_store numeric;
  v_date date := (now() at time zone 'America/Bogota')::date;
begin
  perform pg_advisory_xact_lock(420042);
  select * into v_order from public.orders where id = p_order for update;
  if not found or v_order.courier_id is distinct from p_courier then
    raise exception 'La asignación cambió. Revisa el domiciliario y vuelve a confirmar.';
  end if;
  if v_order.status = 'ENTREGADO' then return; end if;
  if p_expected_fee is distinct from v_order.courier_rate then
    raise exception 'Cambió el valor del domicilio. Abre de nuevo la confirmación.';
  end if;
  v_net := greatest(v_order.subtotal - coalesce(v_order.final_adjustment, 0), 0);
  select cash_part into v_product_cash
    from public.order_payment_split(v_order.payment_method, v_net, v_order.transfer_amount);
  v_fee_transfer := least(v_order.courier_rate, case v_order.payment_method
    when 'TRANSFERENCIA' then greatest(v_order.total - v_net, 0)
    when 'MIXTO' then greatest(coalesce(v_order.transfer_amount, 0) - v_net, 0)
    else 0 end);
  v_fee_cash := least(v_order.courier_rate - v_fee_transfer, greatest(v_order.total - v_net - v_fee_transfer, 0));
  if p_fee_paid is null or p_fee_paid < 0 or p_fee_paid <> round(p_fee_paid, 2)
      or p_fee_paid > v_fee_cash then
    raise exception 'El pago directo supera la parte del domicilio cobrada en efectivo.';
  end if;
  if p_cash is null or p_cash <> round(p_cash, 2) or p_cash < 0
      or p_cash + p_fee_paid > (case v_order.payment_method
        when 'TRANSFERENCIA' then 0
        when 'MIXTO' then coalesce(v_order.cash_amount, 0)
        else v_order.total end) then
    raise exception 'La suma por rendir y el pago directo supera el efectivo del pedido.';
  end if;
  perform set_config('app.actor_id', coalesce(p_actor::text, ''), true);
  update public.orders set courier_cash = p_cash, courier_fee_paid = p_fee_paid where id = p_order;
  perform public.change_order_status(p_order, 'ENTREGADO', p_actor);

  -- La venta de productos ya entró al libro de caja. Retira de cada base
  -- solo la parte de esa venta que todavía está en poder del domiciliario.
  select coalesce(sum(amount) filter (where bolsillo = 'COMPRAS'), 0),
         coalesce(sum(amount) filter (where bolsillo = 'GANANCIA'), 0)
    into v_compras, v_ganancia from public.caja_movements
    where ref_type = 'order' and ref_id = p_order::text and metodo = 'EFECTIVO';
  v_compras := least(v_compras, p_cash);
  v_ganancia := least(v_ganancia, p_cash - v_compras);
  v_fee_cash_in_store := greatest(v_fee_cash - p_fee_paid - greatest(p_cash - v_product_cash, 0), 0);

  insert into public.caja_movements
    (movement_date, tipo, metodo, bolsillo, amount, description, fuente, ref_type, ref_id, created_by)
    select v_date, 'AJUSTE', 'EFECTIVO', m.pocket, -m.amount,
      'Efectivo en poder del domiciliario', format('Pedido #%s', v_order.order_number),
      'courier_cash', p_order::text, p_actor
    from (values ('COMPRAS', v_compras), ('GANANCIA', v_ganancia)) m(pocket, amount)
    where m.amount > 0;
  -- Los cobros del domicilio que ingresan al negocio quedan en caja hasta
  -- pagárselos al domiciliario. Se registran aparte de la venta de productos.
  insert into public.caja_movements
    (movement_date, tipo, metodo, bolsillo, amount, description, fuente, ref_type, ref_id, created_by)
    select v_date, 'AJUSTE', m.method, 'GANANCIA', m.amount, 'Cobro de domicilio por liquidar',
      format('Pedido #%s', v_order.order_number), 'courier_cash', p_order::text, p_actor
    from (values ('EFECTIVO', v_fee_cash_in_store), ('TRANSFERENCIA', v_fee_transfer)) m(method, amount)
    where m.amount > 0;
end;
$$;

create function public.undo_courier_cash() returns trigger language plpgsql set search_path = public as $$
begin
  delete from public.caja_movements where ref_type = 'courier_cash' and ref_id = old.id::text;
  return new;
end;
$$;

create trigger trg_undo_courier_cash after update of status on public.orders
  for each row when (old.status = 'ENTREGADO' and new.status <> 'ENTREGADO')
  execute function public.undo_courier_cash();

create function public.snapshot_courier_deliveries() returns trigger language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(420042);
  insert into public.courier_settlements (closing_date, courier_id, courier_name)
    select distinct new.closing_date, c.id, c.name
    from public.orders o join public.couriers c on c.id = o.courier_id
    where o.status = 'ENTREGADO' and o.delivered_at < ((new.closing_date + 1)::timestamp at time zone 'America/Bogota')
      and not exists (select 1 from courier_deliveries d where d.order_id = o.id)
    on conflict (closing_date, courier_id) do nothing;

  insert into public.courier_deliveries (order_id, settlement_id, order_number, delivered_at, rate, cash, cash_compras, fee_paid)
    select o.id, s.id, o.order_number::text, o.delivered_at, o.courier_rate, o.courier_cash,
      coalesce((select -sum(m.amount) from public.caja_movements m
        where m.ref_type = 'courier_cash' and m.ref_id = o.id::text and m.bolsillo = 'COMPRAS' and m.amount < 0), 0),
      o.courier_fee_paid
    from public.orders o join public.courier_settlements s
      on s.courier_id = o.courier_id and s.closing_date = new.closing_date
    where o.status = 'ENTREGADO' and o.delivered_at < ((new.closing_date + 1)::timestamp at time zone 'America/Bogota')
    on conflict (order_id) do nothing;
  return new;
end;
$$;

create trigger trg_snapshot_courier_deliveries after insert on public.daily_closings
  for each row execute function public.snapshot_courier_deliveries();

create function public.snapshot_closing_cash() returns trigger language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(420042);
  new.details := jsonb_set(new.details, '{caja_esperada}', (
    select to_jsonb(coalesce(sum(amount), 0)) from public.caja_movements
    where movement_date = new.closing_date and metodo = 'EFECTIVO'
  ));
  new.details := jsonb_set(new.details, '{domicilios_sin_asignacion}', (
    select to_jsonb(count(*)) from public.orders where status = 'ENTREGADO'
      and delivery_type = 'DOMICILIO' and courier_id is null and not courier_external
      and delivered_at >= (new.closing_date::timestamp at time zone 'America/Bogota')
      and delivered_at < ((new.closing_date + 1)::timestamp at time zone 'America/Bogota')
  ));
  return new;
end;
$$;

create trigger trg_snapshot_closing_cash before insert on public.daily_closings
  for each row execute function public.snapshot_closing_cash();

create function public.record_courier_transaction(p_id uuid, p_settlement uuid, p_kind text,
  p_amount numeric, p_method text, p_pocket text, p_actor uuid)
returns void language plpgsql set search_path = public as $$
declare
  v_settlement public.courier_settlements%rowtype;
  v_rate numeric;
  v_cash numeric;
  v_compras numeric;
  v_paid numeric;
  v_returned numeric;
  v_to_compras numeric;
  v_date date := (now() at time zone 'America/Bogota')::date;
  v_label text;
begin
  perform pg_advisory_xact_lock(420042);
  select * into v_settlement from public.courier_settlements where id = p_settlement for update;
  if not found then raise exception 'Liquidación no encontrada.'; end if;
  if exists (select 1 from courier_transactions where id = p_id) then return; end if;
  if p_kind not in ('PAGO', 'RENDICION', 'COMPENSACION') or p_amount is null or p_amount <= 0
      or p_amount <> round(p_amount, 2) then raise exception 'Movimiento inválido.'; end if;
  if p_kind <> 'PAGO' and p_method <> 'EFECTIVO' then raise exception 'La rendición se registra en efectivo.'; end if;
  select coalesce(sum(rate - fee_paid), 0), coalesce(sum(cash), 0), coalesce(sum(cash_compras), 0)
    into v_rate, v_cash, v_compras from courier_deliveries where settlement_id = p_settlement;
  select coalesce(sum(amount) filter (where kind <> 'RENDICION'), 0),
         coalesce(sum(amount) filter (where kind <> 'PAGO'), 0)
    into v_paid, v_returned from courier_transactions where settlement_id = p_settlement;
  if (p_kind <> 'RENDICION' and p_amount > v_rate - v_paid)
      or (p_kind <> 'PAGO' and p_amount > v_cash - v_returned) then
    raise exception 'El monto supera el saldo pendiente.';
  end if;

  perform set_config('app.actor_id', coalesce(p_actor::text, ''), true);
  insert into courier_transactions (id, settlement_id, kind, amount, method, pocket, transaction_date, actor)
    values (p_id, p_settlement, p_kind, p_amount, p_method, p_pocket, v_date, p_actor);
  v_label := format('%s · %s', v_settlement.courier_name, v_settlement.closing_date);

  if p_kind <> 'PAGO' then
    -- Una rendición repone primero el efectivo pendiente de la Base de Compras.
    v_to_compras := least(p_amount, greatest(v_compras - v_returned, 0));
    insert into public.caja_movements
      (movement_date, tipo, metodo, bolsillo, amount, description, fuente, ref_type, ref_id, created_by)
      select v_date, 'AJUSTE', 'EFECTIVO', m.pocket, m.amount,
        case when p_kind = 'COMPENSACION' then 'Rendición compensada' else 'Rendición de domiciliario' end,
        v_label, 'courier_transaction', p_id::text, p_actor
      from (values ('COMPRAS', v_to_compras), ('GANANCIA', p_amount - v_to_compras)) m(pocket, amount)
      where m.amount > 0;
  end if;

  if p_kind <> 'RENDICION' then
    insert into public.caja_movements
      (movement_date, tipo, metodo, bolsillo, amount, description, fuente, ref_type, ref_id, created_by)
      values (v_date, 'AJUSTE', p_method, p_pocket, -p_amount,
        'Liquidación de domicilio', v_label, 'courier_transaction', p_id::text, p_actor);
  end if;
end;
$$;

create function public.protect_courier_movement() returns trigger language plpgsql set search_path = public as $$
begin
  if old.ref_type = 'courier_transaction'
    or (old.ref_type = 'courier_cash' and pg_trigger_depth() = 1) then
    raise exception 'Este movimiento pertenece a una liquidación de domiciliarios.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger trg_protect_courier_movement before update or delete on public.caja_movements
  for each row execute function public.protect_courier_movement();

-- Serializa la reversión con el cierre y con la creación de una entrega.
alter function public.undo_order_status(uuid, uuid) rename to undo_order_status_before_couriers;
create function public.undo_order_status(p_order_id uuid, p_actor uuid default null)
returns public.order_status language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(420042);
  return public.undo_order_status_before_couriers(p_order_id, p_actor);
end;
$$;

revoke all on function public.undo_order_status(uuid, uuid) from public, anon, authenticated;
grant execute on function public.undo_order_status(uuid, uuid) to service_role;

revoke all on function public.assign_courier(uuid, uuid, boolean, uuid) from public, anon, authenticated;
revoke all on function public.record_courier_delivery(uuid, uuid, numeric, numeric, numeric, uuid) from public, anon, authenticated;
revoke all on function public.record_courier_transaction(uuid, uuid, text, numeric, text, text, uuid) from public, anon, authenticated;
grant execute on function public.assign_courier(uuid, uuid, boolean, uuid) to service_role;
grant execute on function public.record_courier_delivery(uuid, uuid, numeric, numeric, numeric, uuid) to service_role;
grant execute on function public.record_courier_transaction(uuid, uuid, text, numeric, text, text, uuid) to service_role;

commit;
