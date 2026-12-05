-- Ejecutar el archivo completo en una consulta nueva.
begin;

-- El alta actual no define una tarifa fija. Conserva las tarifas que
-- todavía puedan usar las instalaciones con la versión anterior.
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public' and table_name = 'couriers'
      and column_name = 'rate' and is_nullable = 'NO'
  ) then
    alter table public.couriers alter column rate drop not null;
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
