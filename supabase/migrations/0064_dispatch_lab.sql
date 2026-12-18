begin;
-- Isolated rehearsal data. No business table references or business triggers.
create table public.dispatch_labs (
 id uuid primary key default gen_random_uuid(),
 code text not null unique check(code ~ '^[0-9]{6}$'),
 owner_id uuid not null unique,
 invitation uuid not null unique default gen_random_uuid(),
 expires_at timestamptz not null default (now()+interval '1 hour'),
 version integer not null default 0,
 state jsonb not null default '{"jobs":[],"events":[],"drivers":{}}'
);
create table public.dispatch_lab_positions (
 lab uuid not null references public.dispatch_labs on delete cascade,
 driver uuid not null,
 point jsonb not null,
 captured_at timestamptz not null,
 primary key(lab,driver)
);
create table public.dispatch_lab_signals (
 lab uuid not null references public.dispatch_labs on delete cascade,
 user_id uuid not null,
 revision integer not null,
 primary key(lab,user_id)
);
alter table public.dispatch_labs enable row level security;
alter table public.dispatch_lab_positions enable row level security;
alter table public.dispatch_lab_signals enable row level security;
revoke all on public.dispatch_labs, public.dispatch_lab_positions,public.dispatch_lab_signals from public,anon,authenticated;
grant select,insert,update,delete on public.dispatch_labs, public.dispatch_lab_positions,public.dispatch_lab_signals to service_role;
grant select on public.dispatch_lab_signals to authenticated;
create policy own_lab_signal on public.dispatch_lab_signals for select to authenticated using(user_id=auth.uid());
alter publication supabase_realtime add table public.dispatch_lab_signals;
create function public.notify_dispatch_lab() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.dispatch_lab_signals(lab,user_id,revision)
 select new.id,uid,new.version from (
 select new.owner_id as uid union select (value->>'uid')::uuid from jsonb_each(new.state->'drivers')
 ) participants order by uid
 on conflict(lab,user_id) do update set revision=excluded.revision;
 delete from public.dispatch_lab_signals s where lab=new.id and s.user_id<>new.owner_id and not exists(
 select from jsonb_each(new.state->'drivers') where value->>'uid'=s.user_id::text);
 delete from public.dispatch_lab_positions p where p.lab=new.id and not (new.state->'drivers' ? p.driver::text);
 return new;
end $$;
revoke execute on function public.notify_dispatch_lab() from public,anon,authenticated;
create trigger lab_change after insert or update on public.dispatch_labs for each row execute function public.notify_dispatch_lab();
create function public.save_lab_position(p_lab uuid,p_driver uuid,p_point jsonb,p_at timestamptz)
returns boolean language plpgsql set search_path='' as $$
begin
 if p_at not between now()-interval '45 seconds' and now()+interval '5 seconds' or not exists(
 select from public.dispatch_labs where id=p_lab and expires_at>now() and state->'drivers' ? p_driver::text for share) then return false;end if;
 insert into public.dispatch_lab_positions as p(lab,driver,point,captured_at) values(p_lab,p_driver,p_point,p_at)
 on conflict(lab,driver) do update set point=excluded.point,captured_at=excluded.captured_at where p.captured_at<excluded.captured_at;
 return found;
end $$;
revoke execute on function public.save_lab_position(uuid,uuid,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.save_lab_position(uuid,uuid,jsonb,timestamptz) to service_role;
create extension if not exists pg_cron;
select cron.schedule('tetsu-dispatch-lab-expire','* * * * *','delete from public.dispatch_labs where expires_at <= now()');
notify pgrst,'reload schema';
commit;
