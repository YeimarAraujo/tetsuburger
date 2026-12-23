begin;
-- Last report only. No coordinates, device tokens or customer data.
create table public.delivery_ios_status (
 courier_id uuid primary key references public.couriers(id) on delete cascade,
 mode text not null check (mode in ('ios-local','ios-denied','ios-pending','ios-push-error','ios-pwa','ios-native')),
 realtime boolean not null,
 pwa_priority boolean not null default false,
 reported_at timestamptz not null default now()
);
alter table public.delivery_ios_status enable row level security;
revoke all on public.delivery_ios_status from public, anon, authenticated;
grant select,insert,update,delete on public.delivery_ios_status to service_role;
create or replace function public.tag_delivery_gateway() returns trigger language plpgsql security definer set search_path='' as $$
begin
  select case left(d.token,4) when 'web:' then 'PWA' when 'ios:' then 'iOS' else 'Android' end into new.provider
    from public.delivery_devices d where d.id=new.device_id and d.courier_id=new.courier_id;
  if new.provider is null then return null; end if;
  return new;
end $$;
revoke execute on function public.tag_delivery_gateway() from public,anon,authenticated;
commit;
