-- =====================================================================
-- Migrare 002: funcții de securitate, triggere de integritate, audit
-- =====================================================================

-- ---------------------------------------------------------------------
-- Context utilizator / rol
-- ---------------------------------------------------------------------
create or replace function app.current_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select ur.role
  from public.user_roles ur
  join public.profiles p on p.id = ur.user_id
  where ur.user_id = auth.uid() and p.active
  limit 1;
$$;

create or replace function app.has_role(variadic roles public.app_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(app.current_role() = any (roles), false);
$$;

create or replace function app.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select app.has_role('administrator'); $$;

-- Indicatori de context setați doar de funcțiile RPC (tranzacție locală).
create or replace function app.in_rpc()
returns boolean language sql stable set search_path = ''
as $$ select coalesce(current_setting('app.rpc', true), '') = 'on'; $$;

create or replace function app.restoring()
returns boolean language sql stable set search_path = ''
as $$ select coalesce(current_setting('app.restoring', true), '') = 'on'; $$;

create or replace function app.begin_rpc(p_reason text default null, p_action text default null)
returns void language plpgsql set search_path = ''
as $$
begin
  perform set_config('app.rpc', 'on', true);
  perform set_config('app.reason', coalesce(p_reason, ''), true);
  perform set_config('app.action', coalesce(p_action, ''), true);
end;
$$;

create or replace function app.end_rpc()
returns void language plpgsql set search_path = ''
as $$
begin
  perform set_config('app.rpc', 'off', true);
  perform set_config('app.reason', '', true);
  perform set_config('app.action', '', true);
end;
$$;

create or replace function app.require_role(variadic roles public.app_role[])
returns public.app_role
language plpgsql
stable
security definer
set search_path = ''
as $$
declare r public.app_role;
begin
  if auth.uid() is null then
    raise exception 'Autentificare necesară.' using errcode = '42501';
  end if;
  r := app.current_role();
  if r is null or not (r = any (roles)) then
    raise exception 'Nu aveți permisiunea necesară pentru această operațiune.' using errcode = '42501';
  end if;
  return r;
end;
$$;

grant usage on schema app to authenticated, service_role;
grant execute on all functions in schema app to authenticated, service_role;
alter default privileges in schema app grant execute on functions to authenticated, service_role;
revoke execute on all functions in schema app from anon, public;
grant execute on function app.normalize_name(text) to anon, authenticated;
grant execute on function app.initcap_first(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Profil automat la crearea unui utilizator.
-- Primul utilizator creat devine automat Administrator (bootstrap).
-- ---------------------------------------------------------------------
create or replace function app.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(nullif(new.raw_app_meta_data ->> 'full_name', ''), nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)),
    new.email
  )
  on conflict (id) do nothing;

  if not exists (select 1 from public.user_roles where role = 'administrator') then
    v_role := 'administrator';
  else
    -- Rolul poate fi transmis doar prin app_metadata (setat de funcția server admin-users).
    begin
      v_role := nullif(new.raw_app_meta_data ->> 'role', '')::public.app_role;
    exception when others then
      v_role := null;
    end;
  end if;

  if v_role is not null then
    insert into public.user_roles (user_id, role) values (new.id, v_role)
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function app.handle_new_user();

-- Nu se poate elimina ultimul administrator activ.
create or replace function app.protect_last_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.restoring() then return coalesce(new, old); end if;
  if (tg_op = 'DELETE' and old.role = 'administrator')
     or (tg_op = 'UPDATE' and old.role = 'administrator' and new.role <> 'administrator') then
    if (select count(*) from public.user_roles ur join public.profiles p on p.id = ur.user_id
        where ur.role = 'administrator' and p.active and ur.id <> old.id) = 0 then
      raise exception 'Nu se poate elimina ultimul administrator activ.' using errcode = 'P0001';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;
drop trigger if exists user_roles_protect_admin on public.user_roles;
create trigger user_roles_protect_admin
  before update or delete on public.user_roles
  for each row execute function app.protect_last_admin();

create or replace function app.protect_last_admin_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.active and not new.active
     and exists (select 1 from public.user_roles where user_id = old.id and role = 'administrator')
     and (select count(*) from public.user_roles ur join public.profiles p on p.id = ur.user_id
          where ur.role = 'administrator' and p.active and p.id <> old.id) = 0 then
    raise exception 'Nu se poate dezactiva ultimul administrator activ.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_protect_admin on public.profiles;
create trigger profiles_protect_admin
  before update on public.profiles
  for each row execute function app.protect_last_admin_profile();

-- ---------------------------------------------------------------------
-- Versiune + timestamp (detectare modificări concurente)
-- ---------------------------------------------------------------------
create or replace function app.touch_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if app.restoring() then return new; end if;
  new.updated_at := now();
  if to_jsonb(new) ? 'version' then
    new := jsonb_populate_record(new, jsonb_build_object('version', coalesce((to_jsonb(old) ->> 'version')::int, 0) + 1));
  end if;
  if to_jsonb(new) ? 'updated_by' then
    new := jsonb_populate_record(new, jsonb_build_object('updated_by', auth.uid()));
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'user_roles', 'categories', 'suppliers', 'products', 'stock_locations',
    'bar_inventory_sessions', 'bar_inventory_items', 'bar_shifts', 'bar_shift_items',
    'kitchen_inventory_sessions', 'kitchen_inventory_items', 'app_settings'
  ] loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function app.touch_row()', t || '_touch', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Produse: normalizare denumire, cod automat, istoric prețuri
-- ---------------------------------------------------------------------
create or replace function app.products_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_scope public.category_scope;
begin
  if app.restoring() then return new; end if;
  new.name := app.initcap_first(regexp_replace(btrim(new.name), '\s+', ' ', 'g'));
  if new.code is null or btrim(new.code) = '' then
    new.code := case new.department when 'bucatarie' then 'BUC-' else 'BAR-' end
                || lpad(nextval('public.product_code_seq')::text, 5, '0');
  else
    new.code := upper(btrim(new.code));
  end if;
  if new.archived_at is not null then
    new.active := false;
  end if;
  -- Categoria trebuie să corespundă departamentului.
  select scope into v_scope from public.categories where id = new.category_id;
  if v_scope is null then
    raise exception 'Categoria selectată nu există.' using errcode = '23503';
  end if;
  if (new.department = 'bar' and v_scope <> 'bar') or (new.department = 'bucatarie' and v_scope <> 'bucatarie') then
    raise exception 'Categoria „%” nu aparține departamentului selectat.',
      (select name from public.categories where id = new.category_id) using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists products_before_write on public.products;
create trigger products_before_write
  before insert or update on public.products
  for each row execute function app.products_before_write();

create or replace function app.products_price_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.restoring() then return new; end if;
  if tg_op = 'INSERT'
     or new.purchase_price is distinct from old.purchase_price
     or new.sale_price is distinct from old.sale_price
     or new.package_qty is distinct from old.package_qty
     or new.portion_qty is distinct from old.portion_qty then
    insert into public.price_history (product_id, purchase_price, package_qty, sale_price, portion_qty,
                                      old_purchase_price, old_sale_price, changed_by, reason)
    values (new.id, new.purchase_price, new.package_qty, new.sale_price, new.portion_qty,
            case when tg_op = 'UPDATE' then old.purchase_price end,
            case when tg_op = 'UPDATE' then old.sale_price end,
            auth.uid(), nullif(current_setting('app.reason', true), ''));
  end if;
  return new;
end;
$$;
drop trigger if exists products_price_history on public.products;
create trigger products_price_history
  after insert or update on public.products
  for each row execute function app.products_price_history();

-- Produsele nu se șterg fizic: se arhivează (protecție date istorice).
create or replace function app.block_delete()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if app.restoring() then return old; end if;
  raise exception 'Ștergerea definitivă nu este permisă. Folosiți arhivarea.' using errcode = '42501';
end;
$$;
drop trigger if exists products_block_delete on public.products;
create trigger products_block_delete before delete on public.products
  for each row execute function app.block_delete();
drop trigger if exists categories_block_delete on public.categories;
create trigger categories_block_delete before delete on public.categories
  for each row execute function app.block_delete();

-- ---------------------------------------------------------------------
-- Instantanee la inserarea liniilor de inventar (denumire, categorie, prețuri)
-- ---------------------------------------------------------------------
create or replace function app.item_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p record;
begin
  if app.restoring() then return new; end if;
  select pr.name, pr.unit, pr.purchase_price, pr.package_qty, pr.sale_price, pr.portion_qty, pr.min_stock, c.name as category_name
    into p
  from public.products pr join public.categories c on c.id = pr.category_id
  where pr.id = new.product_id;
  if not found then
    raise exception 'Produsul nu există.' using errcode = '23503';
  end if;
  new.product_name := coalesce(new.product_name, p.name);
  new.category_name := coalesce(new.category_name, p.category_name);
  new.unit := coalesce(new.unit, p.unit);
  new.purchase_price := coalesce(new.purchase_price, p.purchase_price);
  new.package_qty := coalesce(new.package_qty, p.package_qty);
  if tg_table_name <> 'kitchen_inventory_items' then
    new := jsonb_populate_record(new, jsonb_build_object(
      'sale_price', coalesce((to_jsonb(new) ->> 'sale_price')::numeric, p.sale_price),
      'portion_qty', coalesce((to_jsonb(new) ->> 'portion_qty')::numeric, p.portion_qty)
    ));
  end if;
  if tg_table_name = 'bar_inventory_items' then
    new := jsonb_populate_record(new, jsonb_build_object(
      'min_stock', coalesce((to_jsonb(new) ->> 'min_stock')::numeric, p.min_stock)));
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Blocarea liniilor din sesiuni finalizate / ture închise
-- ---------------------------------------------------------------------
create or replace function app.guard_item_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent uuid := coalesce(new.session_id, old.session_id);
  v_status text;
  v_role public.app_role;
begin
  if app.restoring() then return coalesce(new, old); end if;

  if tg_table_name = 'bar_inventory_items' then
    select status::text into v_status from public.bar_inventory_sessions where id = v_parent for share;
  else
    select status::text into v_status from public.kitchen_inventory_sessions where id = v_parent for share;
  end if;

  if v_status = 'finalizat' and not app.in_rpc() then
    raise exception 'Inventarul este finalizat și blocat. Doar administratorul îl poate redeschide.' using errcode = 'P0001';
  end if;

  if tg_op = 'UPDATE' and not app.in_rpc() then
    v_role := app.current_role();
    if new.product_id <> old.product_id or new.session_id <> old.session_id then
      raise exception 'Produsul unei linii de inventar nu poate fi schimbat.' using errcode = 'P0001';
    end if;
    if v_role is distinct from 'administrator' and (
         new.purchase_price is distinct from old.purchase_price
      or new.package_qty is distinct from old.package_qty
      or (to_jsonb(new) ->> 'sale_price') is distinct from (to_jsonb(old) ->> 'sale_price')
      or (to_jsonb(new) ->> 'portion_qty') is distinct from (to_jsonb(old) ->> 'portion_qty')) then
      raise exception 'Nu aveți permisiunea de a modifica prețurile.' using errcode = '42501';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create or replace function app.guard_shift_item_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.shift_status;
  v_role public.app_role;
begin
  if app.restoring() then return coalesce(new, old); end if;
  select status into v_status from public.bar_shifts where id = coalesce(new.shift_id, old.shift_id) for share;

  if v_status = 'inchisa' and not app.in_rpc() then
    raise exception 'Tura este închisă și blocată. Doar administratorul o poate redeschide.' using errcode = 'P0001';
  end if;

  if tg_op = 'UPDATE' and not app.in_rpc() then
    v_role := app.current_role();
    if new.product_id <> old.product_id or new.shift_id <> old.shift_id then
      raise exception 'Produsul unei linii de tură nu poate fi schimbat.' using errcode = 'P0001';
    end if;
    if new.stoc_initial is distinct from old.stoc_initial or new.stoc_initial_original is distinct from old.stoc_initial_original then
      raise exception 'Corecția stocului de început necesită un motiv (folosiți „Corectează stoc început”).' using errcode = 'P0001';
    end if;
    if v_role is distinct from 'administrator' and (
         new.purchase_price is distinct from old.purchase_price
      or new.package_qty is distinct from old.package_qty
      or new.sale_price is distinct from old.sale_price
      or new.portion_qty is distinct from old.portion_qty) then
      raise exception 'Nu aveți permisiunea de a modifica prețurile.' using errcode = '42501';
    end if;
  end if;

  -- Prima modificare trece tura din „Deschisă” în „În desfășurare”.
  if tg_op = 'UPDATE' and v_status = 'deschisa' then
    update public.bar_shifts set status = 'in_desfasurare'
    where id = new.shift_id and status = 'deschisa';
  end if;
  return coalesce(new, old);
end;
$$;

-- Sesiunile / turele își schimbă statusul doar prin funcțiile dedicate.
create or replace function app.guard_session_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.restoring() or app.in_rpc() then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if old.status <> 'ciorna' then
      raise exception 'Doar inventarele în stadiu de ciornă pot fi șterse.' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if new.status is distinct from old.status
     or new.finalized_at is distinct from old.finalized_at
     or new.inventory_date is distinct from old.inventory_date and old.status <> 'ciorna' then
    raise exception 'Statusul inventarului se modifică doar prin finalizare / redeschidere.' using errcode = 'P0001';
  end if;
  if new.inventory_date is distinct from old.inventory_date and not app.is_admin() then
    raise exception 'Doar administratorul poate modifica data inventarului.' using errcode = '42501';
  end if;
  if old.status = 'finalizat' and (new.notes is distinct from old.notes) then
    raise exception 'Inventarul este finalizat și blocat.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function app.guard_shift_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.restoring() or app.in_rpc() then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    raise exception 'Turele nu pot fi șterse.' using errcode = '42501';
  end if;
  -- Trecerea automată deschisă → în desfășurare este permisă.
  if new.status is distinct from old.status
     and not (old.status = 'deschisa' and new.status = 'in_desfasurare') then
    raise exception 'Statusul turei se modifică doar prin închidere / redeschidere.' using errcode = 'P0001';
  end if;
  if old.status = 'inchisa' then
    raise exception 'Tura este închisă și blocată.' using errcode = 'P0001';
  end if;
  if new.closed_at is distinct from old.closed_at or new.previous_shift_id is distinct from old.previous_shift_id
     or new.barman_id is distinct from old.barman_id or new.needs_reconciliation is distinct from old.needs_reconciliation then
    raise exception 'Câmpul nu poate fi modificat direct.' using errcode = 'P0001';
  end if;
  if new.end_date < new.start_date then
    raise exception 'Data de sfârșit a turei nu poate fi înaintea datei de început.' using errcode = '23514';
  end if;
  return new;
end;
$$;

do $$
begin
  drop trigger if exists bar_items_snapshot on public.bar_inventory_items;
  create trigger bar_items_snapshot before insert on public.bar_inventory_items
    for each row execute function app.item_snapshot();
  drop trigger if exists shift_items_snapshot on public.bar_shift_items;
  create trigger shift_items_snapshot before insert on public.bar_shift_items
    for each row execute function app.item_snapshot();
  drop trigger if exists kitchen_items_snapshot on public.kitchen_inventory_items;
  create trigger kitchen_items_snapshot before insert on public.kitchen_inventory_items
    for each row execute function app.item_snapshot();

  drop trigger if exists bar_items_guard on public.bar_inventory_items;
  create trigger bar_items_guard before insert or update or delete on public.bar_inventory_items
    for each row execute function app.guard_item_write();
  drop trigger if exists kitchen_items_guard on public.kitchen_inventory_items;
  create trigger kitchen_items_guard before insert or update or delete on public.kitchen_inventory_items
    for each row execute function app.guard_item_write();
  drop trigger if exists shift_items_guard on public.bar_shift_items;
  create trigger shift_items_guard before insert or update or delete on public.bar_shift_items
    for each row execute function app.guard_shift_item_write();

  drop trigger if exists bar_sessions_guard on public.bar_inventory_sessions;
  create trigger bar_sessions_guard before update or delete on public.bar_inventory_sessions
    for each row execute function app.guard_session_write();
  drop trigger if exists kitchen_sessions_guard on public.kitchen_inventory_sessions;
  create trigger kitchen_sessions_guard before update or delete on public.kitchen_inventory_sessions
    for each row execute function app.guard_session_write();
  drop trigger if exists bar_shifts_guard on public.bar_shifts;
  create trigger bar_shifts_guard before update or delete on public.bar_shifts
    for each row execute function app.guard_shift_write();
end $$;

-- ---------------------------------------------------------------------
-- AUDIT
-- ---------------------------------------------------------------------
create or replace function app.log_event(
  p_module text, p_action text, p_table text, p_record uuid,
  p_old jsonb default null, p_new jsonb default null, p_reason text default null,
  p_product_id uuid default null, p_product_name text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
begin
  if v_uid is not null then
    select email, full_name into v_email, v_name from public.profiles where id = v_uid;
  end if;
  insert into public.audit_logs (user_id, user_email, user_name, module, action, table_name, record_id,
                                 product_id, product_name, old_values, new_values, reason)
  values (v_uid, v_email, v_name, p_module, p_action, p_table, p_record,
          p_product_id, p_product_name, p_old, p_new,
          coalesce(nullif(p_reason, ''), nullif(current_setting('app.reason', true), '')));
end;
$$;

create or replace function app.audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_old_diff jsonb := '{}'::jsonb;
  v_new_diff jsonb := '{}'::jsonb;
  k text;
  v_ignore text[] := array['updated_at', 'version', 'updated_by', 'created_at', 'name_normalized',
                           'stoc_final_calc', 'valoare_vanduta', 'valoare_stoc', 'valoare_protocol',
                           'valoare_stoc_final', 'cantitate_vanduta'];
  v_action text;
  v_product uuid;
  v_product_name text;
  v_record uuid;
begin
  if app.restoring() then return coalesce(new, old); end if;
  v_old := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new := case when tg_op in ('UPDATE', 'INSERT') then to_jsonb(new) end;

  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if not (k = any (v_ignore)) and (v_new -> k) is distinct from (v_old -> k) then
        v_old_diff := v_old_diff || jsonb_build_object(k, v_old -> k);
        v_new_diff := v_new_diff || jsonb_build_object(k, v_new -> k);
      end if;
    end loop;
    if v_new_diff = '{}'::jsonb then
      return new;
    end if;
  elsif tg_op = 'INSERT' then
    v_new_diff := v_new - v_ignore;
    v_old_diff := null;
  else
    v_old_diff := v_old - v_ignore;
    v_new_diff := null;
  end if;

  v_action := coalesce(nullif(current_setting('app.action', true), ''),
                       case tg_op when 'INSERT' then 'creare' when 'UPDATE' then 'modificare' else 'stergere' end);
  -- Pentru liniile create în masă de RPC (pornire tură / inventar nou) nu se înregistrează fiecare linie.
  if tg_op = 'INSERT' and tg_table_name in ('bar_inventory_items', 'bar_shift_items', 'kitchen_inventory_items')
     and app.in_rpc() then
    return new;
  end if;

  v_record := coalesce((v_new ->> 'id'), (v_old ->> 'id'))::uuid;
  if tg_table_name = 'products' then
    v_product := v_record;
    v_product_name := coalesce(v_new ->> 'name', v_old ->> 'name');
  elsif coalesce(v_new, v_old) ? 'product_id' then
    v_product := (coalesce(v_new, v_old) ->> 'product_id')::uuid;
    v_product_name := coalesce(v_new ->> 'product_name', v_old ->> 'product_name');
  end if;

  perform app.log_event(tg_argv[0], v_action, tg_table_name, v_record, v_old_diff, v_new_diff, null,
                        v_product, v_product_name);
  return coalesce(new, old);
end;
$$;

do $$
declare
  r record;
begin
  for r in select * from (values
    ('categories', 'Nomenclator'), ('suppliers', 'Nomenclator'), ('products', 'Nomenclator'),
    ('bar_inventory_sessions', 'Bar – Stoc general'), ('bar_inventory_items', 'Bar – Stoc general'),
    ('bar_shifts', 'Bar – Ture'), ('bar_shift_items', 'Bar – Ture'),
    ('kitchen_inventory_sessions', 'Bucătărie'), ('kitchen_inventory_items', 'Bucătărie'),
    ('user_roles', 'Utilizatori'), ('profiles', 'Utilizatori'), ('app_settings', 'Setări')
  ) as t(tbl, module) loop
    execute format('drop trigger if exists %I on public.%I', r.tbl || '_audit', r.tbl);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_trigger(%L)',
                   r.tbl || '_audit', r.tbl, r.module);
  end loop;
end $$;

-- Jurnalul de audit nu poate fi modificat sau șters prin operațiuni normale.
create or replace function app.audit_immutable()
returns trigger language plpgsql set search_path = ''
as $$
begin
  raise exception 'Jurnalul de audit nu poate fi modificat sau șters.' using errcode = '42501';
end;
$$;
drop trigger if exists audit_logs_immutable on public.audit_logs;
create trigger audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function app.audit_immutable();
drop trigger if exists audit_logs_no_truncate on public.audit_logs;
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function app.audit_immutable();
