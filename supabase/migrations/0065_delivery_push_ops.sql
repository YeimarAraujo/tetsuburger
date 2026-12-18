begin;
create extension if not exists pg_net with schema extensions;
alter table public.delivery_notification_outbox
  alter column assignment_id drop not null,
  drop constraint delivery_notification_outbox_device_id_fkey,
  alter column device_id drop not null,
  add constraint delivery_notification_outbox_device_id_fkey foreign key(device_id) references public.delivery_devices(id) on delete set null,
  add column lab_id uuid references public.dispatch_labs(id) on delete cascade,
  add column provider text,
  add column detail text,
  add constraint delivery_push_scope check ((assignment_id is null) <> (lab_id is null));
create index push_by_assignment on public.delivery_notification_outbox(assignment_id,created_at desc);
create index push_by_lab on public.delivery_notification_outbox(lab_id) where lab_id is not null;

-- Keep credentials in delivery_devices. Record only the gateway on each event.
create function public.tag_delivery_gateway() returns trigger language plpgsql security definer set search_path='' as $$
begin
  select case when left(d.token,4)='web:' then 'PWA' else 'Android' end into new.provider
    from public.delivery_devices d where d.id=new.device_id and d.courier_id=new.courier_id;
  if new.provider is null then return null; end if;
  return new;
end $$;
revoke execute on function public.tag_delivery_gateway() from public,anon,authenticated;
create trigger delivery_gateway before insert on public.delivery_notification_outbox
  for each row execute function public.tag_delivery_gateway();

-- Enqueue the test notification within the transaction that records its notice.
create function public.enqueue_lab_notice() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.delivery_notification_outbox(id,lab_id,device_id,courier_id,kind,assignment_version)
  select (m.value->>'notice')::uuid,new.id,d.id,d.courier_id,'ASSIGNED',new.version
  from jsonb_each(new.state->'drivers') m join public.delivery_devices d
    on d.id::text=m.value->>'device' and d.courier_id::text=m.key
  where m.value->>'queuedNotice'=m.value->>'notice' and m.value->>'notice' is not null and m.value->>'notice' is distinct from old.state->'drivers'->m.key->>'notice'
    and new.expires_at>now() on conflict(id) do nothing;
  return new;
end $$;
revoke execute on function public.enqueue_lab_notice() from public,anon,authenticated;
create trigger enqueue_test_push after update of state on public.dispatch_labs
for each row execute function public.enqueue_lab_notice();

create function public.claim_dispatch_events(p_notice uuid default null)
returns setof public.delivery_notification_outbox language plpgsql security definer set search_path='' as $$
begin
  update public.delivery_notification_outbox set finished_at=now(),result='attempts_exhausted'
  where finished_at is null and available_at<=now() and attempts>=5 and (p_notice is null or (lab_id is not null and id=p_notice));
  return query with batch as (
    select id from public.delivery_notification_outbox
    where finished_at is null and available_at<=now() and attempts<5
      and (p_notice is null or (lab_id is not null and id=p_notice))
      and (lab_id is not null or (select count(*)=2 from public.settings where key in ('delivery_module_enabled','delivery_push_enabled') and value='true'::jsonb))
    order by available_at,id limit 10 for update skip locked
  ) update public.delivery_notification_outbox o set attempts=o.attempts+1,available_at=now()+interval '2 minutes'
    from batch where batch.id=o.id returning o.*;
end $$;
revoke execute on function public.claim_dispatch_events(uuid) from public,anon,authenticated;
grant execute on function public.claim_dispatch_events(uuid) to service_role;

create function public.retry_dispatch_notice(p_assignment uuid,p_version integer,p_courier uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare n int;
begin
  perform 1 from public.delivery_assignments a where a.id=p_assignment and a.version=p_version
    and a.courier_id=p_courier and a.status='ASSIGNED' and a.mode<>'EXTERNAL_MANUAL'
    and a.accepted_at is null and a.handed_at is null for update;
  if not found then return 0; end if;
  insert into public.delivery_notification_outbox(assignment_id,device_id,courier_id,kind,assignment_version)
  select p_assignment,d.id,p_courier,'ASSIGNED',p_version from public.delivery_devices d
    join public.couriers c on d.courier_id=c.id
    where c.id=p_courier and c.active and c.auth_user_id is not null
    and (select count(*)=2 from public.settings where key in ('delivery_module_enabled','delivery_push_enabled') and value='true'::jsonb)
    and not exists (select from public.delivery_notification_outbox o where o.assignment_id=p_assignment
      and o.assignment_version=p_version and o.device_id=d.id and o.kind='ASSIGNED'
      and (o.finished_at is null or o.result='sent' or o.created_at>now()-interval '30 seconds'));
  get diagnostics n=row_count;
  return n;
end $$;
revoke execute on function public.retry_dispatch_notice(uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.retry_dispatch_notice(uuid,integer,uuid) to service_role;

-- Only request a worker when there is due work. Never embed the key in cron.job.
select cron.schedule('tetsu-delivery-push','* * * * *',$job$
  select net.http_post(
    url:='https://tetsuburger.vercel.app/api/v1/internal/delivery/push',
    headers:=jsonb_build_object('Authorization','Bearer '||s.decrypted_secret,'Content-Type','application/json'),
    body:='{}'::jsonb,timeout_milliseconds:=30000)
  from vault.decrypted_secrets s where s.name='tetsu_delivery_worker'
    and exists (select from public.delivery_notification_outbox o where finished_at is null and available_at<=now()
      and (o.lab_id is not null or (select count(*)=2 from public.settings where key in ('delivery_module_enabled','delivery_push_enabled') and value='true'::jsonb)));
  delete from public.delivery_notification_outbox where finished_at<now()-interval '7 days';
$job$);
notify pgrst,'reload schema';
commit;
