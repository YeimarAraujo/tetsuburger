begin;

create function public.courier_account_ready(p_courier uuid) returns boolean
language sql stable set search_path = '' as $$
  select p_courier is null or exists (
    select 1 from public.couriers
    where id = p_courier and active and auth_user_id is null
  );
$$;

-- Auth añade app_metadata dentro de la transacción de creación del usuario.
-- El metadato es administrado por el servidor y el cliente no puede escribirlo.
create function public.link_new_courier_account() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  courier uuid := (new.raw_app_meta_data ->> 'tetsu_new_courier_id')::uuid;
  new_registration boolean := coalesce(new.raw_app_meta_data ->> 'tetsu_register_courier', 'false') = 'true';
begin
  if courier is null then return new; end if;
  if tg_op = 'UPDATE' and old.raw_app_meta_data ->> 'tetsu_new_courier_id' = courier::text then
    return new;
  end if;
  if exists (select 1 from public.profiles where id = new.id) then
    raise exception 'COURIER_ACCOUNT_STAFF';
  end if;

  if new_registration then
    insert into public.couriers (id, name, phone, auth_user_id)
      values (courier, trim(new.raw_user_meta_data ->> 'tetsu_courier_name'),
        coalesce(new.raw_user_meta_data ->> 'tetsu_courier_phone', ''), new.id);
  else
    update public.couriers set auth_user_id = new.id
    where id = courier and active and auth_user_id is null;
    if not found then raise exception 'COURIER_ACCOUNT_UNAVAILABLE'; end if;
  end if;
  return new;
end;
$$;

create trigger link_new_courier_account
after insert or update of raw_app_meta_data on auth.users
for each row execute function public.link_new_courier_account();

revoke all on function public.courier_account_ready(uuid), public.link_new_courier_account()
  from public, anon, authenticated;
grant execute on function public.courier_account_ready(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
