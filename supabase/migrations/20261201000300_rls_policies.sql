-- =====================================================================
-- Migrare 003: Row Level Security și drepturi de acces
-- Rolurile: administrator, barman, bucatarie (Personal bucătărie), manager
-- =====================================================================

-- Utilizatorii neautentificați nu au acces la date.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Tabele care nu se modifică direct din client.
revoke insert, update, delete on public.audit_logs from authenticated;
revoke insert, update, delete on public.stock_movements from authenticated;
revoke insert, update, delete on public.import_history from authenticated;
revoke insert, update, delete on public.price_history from authenticated;
revoke insert, update, delete on public.backups from authenticated;
revoke insert, delete on public.profiles from authenticated;
revoke delete on public.products from authenticated;
revoke delete on public.categories from authenticated;
revoke insert, delete on public.bar_shifts from authenticated;
revoke insert, delete on public.stock_locations from authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'user_roles', 'categories', 'suppliers', 'products', 'stock_locations', 'stock_movements',
    'bar_inventory_sessions', 'bar_inventory_items', 'bar_shifts', 'bar_shift_items',
    'kitchen_inventory_sessions', 'kitchen_inventory_items', 'price_history', 'audit_logs',
    'import_history', 'app_settings', 'backups'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Funcție de vizibilitate a turelor: barmanul vede doar tura curentă (activă).
create or replace function app.can_view_shift(p_shift uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.bar_shifts s
    where s.id = p_shift
      and (
        app.has_role('administrator', 'manager')
        or (app.has_role('barman') and s.status in ('deschisa', 'in_desfasurare'))
      )
  );
$$;

create or replace function app.can_edit_shift(p_shift uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.bar_shifts s
    where s.id = p_shift
      and (
        (app.has_role('administrator') and s.status <> 'inchisa')
        or (app.has_role('barman') and s.status in ('deschisa', 'in_desfasurare'))
      )
  );
$$;

create or replace function app.can_edit_kitchen(p_session uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.kitchen_inventory_sessions s
    where s.id = p_session
      and (
        (app.has_role('administrator') and s.status <> 'finalizat')
        or (app.has_role('bucatarie') and s.status = 'ciorna')
      )
  );
$$;

create or replace function app.can_edit_bar_session(p_session uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.bar_inventory_sessions s
    where s.id = p_session and app.has_role('administrator') and s.status <> 'finalizat'
  );
$$;

grant execute on function app.can_view_shift(uuid), app.can_edit_shift(uuid),
  app.can_edit_kitchen(uuid), app.can_edit_bar_session(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select app.has_role('administrator', 'manager')));

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using ((select app.is_admin()) or id = (select auth.uid()))
  with check ((select app.is_admin()) or (id = (select auth.uid())));

-- Un utilizator își poate modifica doar numele; activarea este rezervată administratorului.
create or replace function app.profiles_self_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if app.restoring() or app.in_rpc() then return new; end if;
  -- Funcția server admin-users rulează cu rolul service_role (verifică ea însăși că apelantul este administrator).
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role' then return new; end if;
  if not app.is_admin() and (new.active is distinct from old.active or new.email is distinct from old.email) then
    raise exception 'Nu aveți permisiunea de a modifica acest câmp.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_self_guard on public.profiles;
create trigger profiles_self_guard before update on public.profiles
  for each row execute function app.profiles_self_guard();

-- ---------------------------------------------------------------------
-- user_roles
-- ---------------------------------------------------------------------
drop policy if exists user_roles_select on public.user_roles;
create policy user_roles_select on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select app.is_admin()));
drop policy if exists user_roles_admin_insert on public.user_roles;
create policy user_roles_admin_insert on public.user_roles for insert to authenticated
  with check ((select app.is_admin()));
drop policy if exists user_roles_admin_update on public.user_roles;
create policy user_roles_admin_update on public.user_roles for update to authenticated
  using ((select app.is_admin())) with check ((select app.is_admin()));
drop policy if exists user_roles_admin_delete on public.user_roles;
create policy user_roles_admin_delete on public.user_roles for delete to authenticated
  using ((select app.is_admin()));

-- ---------------------------------------------------------------------
-- Nomenclatoare: citire pentru toți utilizatorii autentificați cu rol; scriere admin
-- ---------------------------------------------------------------------
drop policy if exists categories_select on public.categories;
create policy categories_select on public.categories for select to authenticated
  using ((select app.current_role()) is not null);
drop policy if exists categories_insert on public.categories;
create policy categories_insert on public.categories for insert to authenticated
  with check ((select app.is_admin()));
drop policy if exists categories_update on public.categories;
create policy categories_update on public.categories for update to authenticated
  using ((select app.is_admin())) with check ((select app.is_admin()));

drop policy if exists products_select on public.products;
create policy products_select on public.products for select to authenticated
  using ((select app.current_role()) is not null);
drop policy if exists products_insert on public.products;
create policy products_insert on public.products for insert to authenticated
  with check ((select app.is_admin()));
drop policy if exists products_update on public.products;
create policy products_update on public.products for update to authenticated
  using ((select app.is_admin())) with check ((select app.is_admin()));

drop policy if exists suppliers_select on public.suppliers;
create policy suppliers_select on public.suppliers for select to authenticated
  using ((select app.has_role('administrator', 'manager')));
drop policy if exists suppliers_insert on public.suppliers;
create policy suppliers_insert on public.suppliers for insert to authenticated
  with check ((select app.is_admin()));
drop policy if exists suppliers_update on public.suppliers;
create policy suppliers_update on public.suppliers for update to authenticated
  using ((select app.is_admin())) with check ((select app.is_admin()));
drop policy if exists suppliers_delete on public.suppliers;
create policy suppliers_delete on public.suppliers for delete to authenticated
  using ((select app.is_admin()));

drop policy if exists stock_locations_select on public.stock_locations;
create policy stock_locations_select on public.stock_locations for select to authenticated
  using ((select app.current_role()) is not null);
drop policy if exists stock_locations_update on public.stock_locations;
create policy stock_locations_update on public.stock_locations for update to authenticated
  using ((select app.is_admin())) with check ((select app.is_admin()));

drop policy if exists stock_movements_select on public.stock_movements;
create policy stock_movements_select on public.stock_movements for select to authenticated
  using ((select app.has_role('administrator', 'manager')));

-- ---------------------------------------------------------------------
-- Bar – Stoc general: administrator (scriere), manager (citire)
-- ---------------------------------------------------------------------
drop policy if exists bar_sessions_select on public.bar_inventory_sessions;
create policy bar_sessions_select on public.bar_inventory_sessions for select to authenticated
  using ((select app.has_role('administrator', 'manager')));
drop policy if exists bar_sessions_update on public.bar_inventory_sessions;
create policy bar_sessions_update on public.bar_inventory_sessions for update to authenticated
  using ((select app.is_admin())) with check ((select app.is_admin()));
drop policy if exists bar_sessions_delete on public.bar_inventory_sessions;
create policy bar_sessions_delete on public.bar_inventory_sessions for delete to authenticated
  using ((select app.is_admin()) and status = 'ciorna');
revoke insert on public.bar_inventory_sessions from authenticated;

drop policy if exists bar_items_select on public.bar_inventory_items;
create policy bar_items_select on public.bar_inventory_items for select to authenticated
  using ((select app.has_role('administrator', 'manager')));
drop policy if exists bar_items_insert on public.bar_inventory_items;
create policy bar_items_insert on public.bar_inventory_items for insert to authenticated
  with check (app.can_edit_bar_session(session_id));
drop policy if exists bar_items_update on public.bar_inventory_items;
create policy bar_items_update on public.bar_inventory_items for update to authenticated
  using (app.can_edit_bar_session(session_id)) with check (app.can_edit_bar_session(session_id));
drop policy if exists bar_items_delete on public.bar_inventory_items;
create policy bar_items_delete on public.bar_inventory_items for delete to authenticated
  using (app.can_edit_bar_session(session_id));

-- ---------------------------------------------------------------------
-- Bar – Ture
-- ---------------------------------------------------------------------
drop policy if exists bar_shifts_select on public.bar_shifts;
create policy bar_shifts_select on public.bar_shifts for select to authenticated
  using (
    (select app.has_role('administrator', 'manager'))
    or ((select app.has_role('barman')) and status in ('deschisa', 'in_desfasurare'))
  );
drop policy if exists bar_shifts_update on public.bar_shifts;
create policy bar_shifts_update on public.bar_shifts for update to authenticated
  using (
    ((select app.is_admin()) and status <> 'inchisa')
    or ((select app.has_role('barman')) and status in ('deschisa', 'in_desfasurare'))
  )
  with check (
    (select app.is_admin())
    or ((select app.has_role('barman')) and status in ('deschisa', 'in_desfasurare'))
  );

drop policy if exists shift_items_select on public.bar_shift_items;
create policy shift_items_select on public.bar_shift_items for select to authenticated
  using (app.can_view_shift(shift_id));
drop policy if exists shift_items_update on public.bar_shift_items;
create policy shift_items_update on public.bar_shift_items for update to authenticated
  using (app.can_edit_shift(shift_id)) with check (app.can_edit_shift(shift_id));
revoke insert, delete on public.bar_shift_items from authenticated;

-- ---------------------------------------------------------------------
-- Bucătărie: administrator, personal bucătărie (scriere ciornă), manager (citire)
-- ---------------------------------------------------------------------
drop policy if exists kitchen_sessions_select on public.kitchen_inventory_sessions;
create policy kitchen_sessions_select on public.kitchen_inventory_sessions for select to authenticated
  using ((select app.has_role('administrator', 'manager', 'bucatarie')));
drop policy if exists kitchen_sessions_update on public.kitchen_inventory_sessions;
create policy kitchen_sessions_update on public.kitchen_inventory_sessions for update to authenticated
  using (((select app.is_admin()) and status <> 'finalizat') or ((select app.has_role('bucatarie')) and status = 'ciorna'))
  with check ((select app.has_role('administrator', 'bucatarie')));
drop policy if exists kitchen_sessions_delete on public.kitchen_inventory_sessions;
create policy kitchen_sessions_delete on public.kitchen_inventory_sessions for delete to authenticated
  using ((select app.is_admin()) and status = 'ciorna');
revoke insert on public.kitchen_inventory_sessions from authenticated;

drop policy if exists kitchen_items_select on public.kitchen_inventory_items;
create policy kitchen_items_select on public.kitchen_inventory_items for select to authenticated
  using ((select app.has_role('administrator', 'manager', 'bucatarie')));
drop policy if exists kitchen_items_insert on public.kitchen_inventory_items;
create policy kitchen_items_insert on public.kitchen_inventory_items for insert to authenticated
  with check (app.can_edit_kitchen(session_id));
drop policy if exists kitchen_items_update on public.kitchen_inventory_items;
create policy kitchen_items_update on public.kitchen_inventory_items for update to authenticated
  using (app.can_edit_kitchen(session_id)) with check (app.can_edit_kitchen(session_id));
drop policy if exists kitchen_items_delete on public.kitchen_inventory_items;
create policy kitchen_items_delete on public.kitchen_inventory_items for delete to authenticated
  using ((select app.is_admin()) and app.can_edit_kitchen(session_id));

-- ---------------------------------------------------------------------
-- Istoric, audit, importuri, setări, copii de siguranță
-- ---------------------------------------------------------------------
drop policy if exists price_history_select on public.price_history;
create policy price_history_select on public.price_history for select to authenticated
  using ((select app.has_role('administrator', 'manager')));

drop policy if exists audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs for select to authenticated
  using ((select app.is_admin()));

drop policy if exists import_history_select on public.import_history;
create policy import_history_select on public.import_history for select to authenticated
  using ((select app.is_admin()));

drop policy if exists app_settings_select on public.app_settings;
create policy app_settings_select on public.app_settings for select to authenticated
  using ((select app.current_role()) is not null);
drop policy if exists app_settings_update on public.app_settings;
create policy app_settings_update on public.app_settings for update to authenticated
  using ((select app.is_admin())) with check ((select app.is_admin()));
drop policy if exists app_settings_insert on public.app_settings;
create policy app_settings_insert on public.app_settings for insert to authenticated
  with check ((select app.is_admin()));

drop policy if exists backups_select on public.backups;
create policy backups_select on public.backups for select to authenticated
  using ((select app.is_admin()));
