begin;

alter table public.inventory_items
  add column if not exists purchase_category text
  check (purchase_category in ('protein','bakery','dairy','produce','sauces','drink','food','packaging','disposable','cleaning','other'));

alter table public.production_records
  add column if not exists purchase_category text
    check (purchase_category in ('protein','bakery','dairy','produce','sauces','drink','food','packaging','disposable','cleaning','other','mixed')),
  add column if not exists food_amount numeric(12,2),
  add column if not exists packaging_amount numeric(12,2),
  add column if not exists classified_at timestamptz,
  add column if not exists classified_by uuid references public.profiles(id) on delete set null;

alter table public.production_records drop constraint if exists purchase_allocation_valid;
alter table public.production_records add constraint purchase_allocation_valid check (
  case when purchase_category = 'mixed' then
    food_amount is not null and packaging_amount is not null and
    food_amount >= 0 and packaging_amount >= 0 and food_amount + packaging_amount <= total_cost
  else food_amount is null and packaging_amount is null end
);

-- Clasificación inicial por coincidencia exacta. No inferir por proveedor ni por palabras sueltas.
create temporary table purchase_seed (label text primary key, category text) on commit drop;
insert into purchase_seed
select unnest(names), category from (values
  ('protein', array['carne hamburguesa','carne','salchica ranchera','salchicha perro','tocineta']),
  ('bakery', array['pan hamburguesa','pan perro','pan','panes']),
  ('dairy', array['cheddar liquido','crema de queso','queso cheddar','queso costeño','queso mozzarella','cheddar','mozzarella','queso mozarella','mozarella y cheddar']),
  ('produce', array['cebolla caramelizada','lechuga','tomate','verdura','verduras','piña','cebolla blanca','lechuga y tomate','verduras y piña']),
  ('sauces', array['salsa de la casa','salsa de mayonesa','salsa de piña','salsa de tomate','salsa piña','mayonesa','aliños']),
  ('drink', array['coca cola zero 250ml','gaseosa postobon 250ml','gaseosa','gaseosa 4']),
  ('food', array['papas','aceite','harina','verduras y aceite','aceite, lechuga','aceite y  tomate','queso mozzarella y papas','mozarella, tocineta','lechuga y salsa','aceite, tomate, salsas, piña','salsas, papas, tomates','panela','ajo y finas hierbas']),
  ('packaging', array['bolsas #35','empaque papas','papel envoltorio','porta hamburguesa','porta papas para 2','porta papas personal','porta perro','salseros','bolsas kraft','portas perro','empaques']),
  ('disposable', array['guantes negros','pinchos hamburguesa','servilletas','servilletaa']),
  ('cleaning', array['jabon','jabón']),
  ('other', array['domi','domi anju','domicilio gaseosas','grapadora, grapas, guantes'])
) as initial(category,names);

update public.inventory_items i set purchase_category = s.category
from purchase_seed s where lower(trim(i.name)) = s.label and i.purchase_category is null;

update public.production_records p set purchase_category = i.purchase_category, classified_at = now()
from public.inventory_items i where p.inventory_item_id = i.id and i.purchase_category is not null
and p.purchase_category is null and p.classified_at is null;

update public.production_records p set purchase_category = s.category, classified_at = now()
from purchase_seed s where p.inventory_item_id is null and lower(trim(p.description)) = s.label
and p.purchase_category is null and p.classified_at is null;

-- Congelar la categoría al comprar, incluso si después cambia el insumo.
create or replace function public.snapshot_purchase_category() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.inventory_item_id is not null then
    select purchase_category into new.purchase_category from public.inventory_items where id = new.inventory_item_id;
  end if;
  if new.purchase_category is not null or tg_op = 'UPDATE' then
    new.classified_at := clock_timestamp();
    new.classified_by := auth.uid();
  end if;
  return new;
end;
$$;
drop trigger if exists trg_snapshot_purchase_category on public.production_records;
create trigger trg_snapshot_purchase_category before insert or update of purchase_category, food_amount, packaging_amount
  on public.production_records for each row execute function public.snapshot_purchase_category();

notify pgrst, 'reload schema';
commit;

