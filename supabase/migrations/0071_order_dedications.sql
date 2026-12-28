begin;
-- Private to the service role. Never expose personal messages on public orders.
create table public.order_dedications (
 order_id uuid primary key references public.orders(id) on delete cascade,
 content jsonb not null check(jsonb_typeof(content)='object'),
 revision uuid not null default gen_random_uuid()
);
alter table public.order_dedications enable row level security;
revoke all on public.order_dedications from public,anon,authenticated;
grant all on public.order_dedications to service_role;
alter table public.print_jobs drop constraint print_jobs_document_type_check,
 add constraint print_jobs_document_type_check check(document_type in ('customer','internal','dedication')),
 add column dedication_revision uuid;

create or replace function public.print_enqueue_document(p_order uuid,p_request uuid,p_actor uuid,p_copy boolean,p_expected uuid,p_document text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare j public.print_jobs; s text;
begin
  if p_order is null or p_request is null or p_actor is null or p_copy is null or p_document is null or p_document not in ('customer','internal','dedication') then
    raise exception 'invalid request' using errcode='22023';
  end if;
  perform public.print_maintain();
  select status::text into s from public.orders where id=p_order for update;
  if not found or s in ('CANCELADO','PENDIENTE') then return null; end if;
  if p_document='dedication' and not exists(select from public.order_dedications where order_id=p_order) then return null; end if;
  select * into j from public.print_jobs where request_id=p_request;
  if found then
    if j.order_id<>p_order or j.requested_by<>p_actor or j.document_type<>p_document then
      raise exception 'request conflict' using errcode='22023';
    end if;
    return jsonb_build_object('id',j.id,'status',j.status);
  end if;
  select * into j from public.print_jobs where order_id=p_order and document_type=p_document
    and status in ('queued','dispatching') limit 1;
  if found then return jsonb_build_object('id',j.id,'status',j.status); end if;
  select * into j from public.print_jobs where order_id=p_order and document_type=p_document order by created_at desc,id desc limit 1;
  if found and (not p_copy or j.id is distinct from p_expected) then
    return jsonb_build_object('id',j.id,'status',j.status);
  end if;
  if p_copy and not found then return null; end if;
  -- Limita copias intencionales y protege de solicitudes repetidas.
  if (select count(*) from public.print_jobs where order_id=p_order
      and created_at > now()-interval '1 minute') >= 3 then
    raise exception 'copy rate limit' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(781552802,hashtext(p_actor::text));
  if (select count(*) from public.print_jobs where requested_by=p_actor
      and created_at > now()-interval '1 minute') >= 60 then
    raise exception 'operator rate limit' using errcode='22023';
  end if;
  insert into public.print_jobs(order_id, request_id, requested_by, kind, document_type)
    values(p_order,p_request,p_actor,case when p_copy then 'copy' else 'manual' end,p_document)
    returning * into j;
  return jsonb_build_object('id',j.id,'status',j.status);
end $$;



create function public.dedication_save(p_order uuid,p_revision uuid,p_content jsonb)
returns uuid language plpgsql set search_path='' as $$
declare rev uuid;
begin
 perform 1 from public.orders where id=p_order and status::text <> 'CANCELADO' and origin::text <> 'PRUEBA' for update;
 if not found then raise exception 'invalid order'; end if;
 select revision into rev from public.order_dedications where order_id=p_order;
 if rev is distinct from p_revision then raise exception 'changed' using errcode='40001'; end if;
 if exists(select from public.print_jobs where order_id=p_order and document_type='dedication' and status in ('queued','dispatching')) then
   raise exception 'busy' using errcode='55006';
 end if;
 if p_content is null then
   delete from public.order_dedications where order_id=p_order;
   return null;
 end if;
 insert into public.order_dedications(order_id,content) values(p_order,p_content)
 on conflict(order_id) do update set content=excluded.content,revision=excluded.revision returning revision into rev;
 return rev;
end $$;

create function public.dedication_enqueue(p_order uuid,p_revision uuid,p_request uuid,p_actor uuid,p_expected uuid)
returns jsonb language plpgsql set search_path='' as $$
declare last_job public.print_jobs; result jsonb;
begin
 perform 1 from public.orders where id=p_order for update;
 if not exists(select from public.order_dedications where order_id=p_order and revision=p_revision) then return null; end if;
 select * into last_job from public.print_jobs where order_id=p_order and document_type='dedication' order by created_at desc,id desc limit 1;
 if last_job.id is distinct from p_expected then return null; end if;
 result:=public.print_enqueue_document(p_order,p_request,p_actor,p_expected is not null,p_expected,'dedication');
 update public.print_jobs set dedication_revision=p_revision where id=(result->>'id')::uuid and dedication_revision is null;
 return result;
end $$;

create function public.dedication_list(p_ids uuid[]) returns table(order_id uuid,content jsonb,revision uuid,job uuid,state text)
language sql stable set search_path='' as $$
 select d.order_id,d.content,d.revision,j.id,
 case when j.dedication_revision=d.revision then j.status::text when j.id is not null then 'modified' end
 from public.order_dedications d left join lateral (
 select id,status,dedication_revision from public.print_jobs where order_id=d.order_id and document_type='dedication'
 order by created_at desc,id desc limit 1
 ) j on true where d.order_id=any(p_ids);
$$;
revoke all on function public.dedication_save(uuid,uuid,jsonb), public.dedication_enqueue(uuid,uuid,uuid,uuid,uuid), public.dedication_list(uuid[]) from public,anon,authenticated;
grant execute on function public.dedication_save(uuid,uuid,jsonb), public.dedication_enqueue(uuid,uuid,uuid,uuid,uuid), public.dedication_list(uuid[]) to service_role;
create function public.save_dedicated_order(p_header jsonb,p_lines jsonb,p_gift jsonb,p_attempt uuid,p_content jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare saved jsonb;
begin
 saved:=public.save_order(p_header,p_lines,p_gift,p_attempt);
 perform public.dedication_save((saved->>'orderId')::uuid,null,p_content);
 return saved;
end $$;
revoke all on function public.save_dedicated_order(jsonb,jsonb,jsonb,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.save_dedicated_order(jsonb,jsonb,jsonb,uuid,jsonb) to service_role;
/* Tienda pública desactivada. Aplicar solo al activar el checkout con dedicatorias.
create function public.save_web_dedication(p_header jsonb,p_lines jsonb,p_gift jsonb,p_attempt uuid,p_content jsonb,p_quote uuid,p_session_hash text,p_address_hash text)
returns jsonb language plpgsql set search_path='' as $$
declare saved jsonb;
begin
 if p_quote is null then
   saved:=public.save_order(p_header,p_lines,p_gift,p_attempt);
 else
   saved:=public.save_quoted_order(p_header,p_lines,p_gift,p_attempt,p_quote,p_session_hash,p_address_hash);
 end if;
 insert into public.order_dedications(order_id,content) values((saved->>'orderId')::uuid,p_content)
 on conflict(order_id) do nothing;
 return saved;
end $$;
revoke all on function public.save_web_dedication(jsonb,jsonb,jsonb,uuid,jsonb,uuid,text,text) from public,anon,authenticated;
grant execute on function public.save_web_dedication(jsonb,jsonb,jsonb,uuid,jsonb,uuid,text,text) to service_role;
*/
notify pgrst,'reload schema';
commit;
