-- =====================================================================
-- Migrare 005: importuri tranzacționale, copii de siguranță, restaurare
-- =====================================================================

create or replace function app.parse_unit(p text)
returns public.unit_measure
language plpgsql immutable set search_path = ''
as $$
declare v text := app.normalize_name(p);
begin
  return case
    when v is null then null
    when v in ('buc', 'buc.', 'bucata', 'bucati', 'bc', 'pcs') then 'BUC'
    when v in ('sticla', 'sticle', 'st', 'sticla.') then 'STICLA'
    when v in ('ml', 'mililitru', 'mililitri') then 'ML'
    when v in ('l', 'litru', 'litri', 'lt') then 'L'
    when v in ('kg', 'kilogram', 'kilograme') then 'KG'
    when v in ('g', 'gr', 'gram', 'grame') then 'G'
    when v in ('portie', 'portii', 'port') then 'PORTIE'
    else null
  end::public.unit_measure;
end;
$$;

create or replace function app.parse_department(p text)
returns public.department
language plpgsql immutable set search_path = ''
as $$
declare v text := app.normalize_name(p);
begin
  return case
    when v in ('bar') then 'bar'
    when v in ('bucatarie', 'bucatarie.', 'kitchen') then 'bucatarie'
    when v in ('ambele', 'bar si bucatarie', 'bar/bucatarie', 'bar + bucatarie') then 'ambele'
    else null
  end::public.department;
end;
$$;

create or replace function app.json_num(p jsonb, k text)
returns numeric
language plpgsql immutable set search_path = ''
as $$
declare v text := nullif(btrim(p ->> k), '');
begin
  if v is null then return null; end if;
  -- Acceptă virgulă zecimală (format românesc).
  v := replace(replace(v, ' ', ''), ',', '.');
  return v::numeric;
exception when others then
  raise exception 'Valoare numerică invalidă în coloana „%”: %', k, p ->> k using errcode = '22023';
end;
$$;

create or replace function app.check_duplicate_import(p_type text, p_hash text, p_force boolean)
returns void language plpgsql stable security definer set search_path = ''
as $$
declare v_at timestamptz;
begin
  if p_hash is null or coalesce(p_force, false) then return; end if;
  select created_at into v_at from public.import_history
   where import_type = p_type and file_hash = p_hash order by created_at desc limit 1;
  if found then
    raise exception 'Acest fișier a fost deja importat la %. Confirmați explicit dacă doriți reimportul.',
      to_char(v_at at time zone 'Europe/Bucharest', 'DD.MM.YYYY HH24:MI') using errcode = 'NBDUP';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Import nomenclator produse (tot sau nimic)
-- p_mode: 'skip' = produsele existente sunt ignorate; 'update' = sunt actualizate explicit.
-- ---------------------------------------------------------------------
create or replace function public.import_products(
  p_rows jsonb, p_file_name text default null, p_file_hash text default null,
  p_mode text default 'skip', p_force boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_name text; v_code text; v_dept public.department; v_unit public.unit_measure; v_punit public.unit_measure;
  v_scope public.category_scope; v_cat uuid; v_sup uuid; v_existing uuid;
  v_pp numeric; v_sp numeric; v_pkg numeric; v_por numeric; v_min numeric;
  v_seen_names text[] := '{}'; v_seen_codes text[] := '{}';
  v_inserted int := 0; v_updated int := 0; v_skipped int := 0; v_cats int := 0; v_sups int := 0;
  v_skipped_list jsonb := '[]'::jsonb;
  v_default_portion numeric := app.setting_int('default_portion_ml', 50);
  v_import_id uuid;
begin
  perform app.require_role('administrator');
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Fișierul nu conține rânduri de importat.' using errcode = '22023';
  end if;
  if p_mode not in ('skip', 'update') then
    raise exception 'Mod de import invalid.' using errcode = '22023';
  end if;
  perform app.check_duplicate_import('produse', p_file_hash, p_force);
  perform app.begin_rpc('Import: ' || coalesce(p_file_name, 'fișier'), 'import');

  for r in select value as row, ordinality as n from jsonb_array_elements(p_rows) with ordinality loop
    v_name := app.initcap_first(regexp_replace(btrim(coalesce(r.row ->> 'name', '')), '\s+', ' ', 'g'));
    v_code := nullif(upper(btrim(coalesce(r.row ->> 'code', ''))), '');
    if v_name = '' then
      raise exception 'Rândul %: denumirea produsului este obligatorie.', r.n + 1 using errcode = '22023';
    end if;
    if app.normalize_name(v_name) = any (v_seen_names) or (v_code is not null and v_code = any (v_seen_codes)) then
      raise exception 'Rândul %: produsul „%” apare de mai multe ori în fișier.', r.n + 1, v_name using errcode = '23505';
    end if;
    v_seen_names := v_seen_names || app.normalize_name(v_name);
    if v_code is not null then v_seen_codes := v_seen_codes || v_code; end if;

    v_dept := app.parse_department(r.row ->> 'department');
    if v_dept is null then
      raise exception 'Rândul %: departament invalid „%” (Bar / Bucătărie / Ambele).', r.n + 1, coalesce(r.row ->> 'department', '') using errcode = '22023';
    end if;
    v_unit := app.parse_unit(r.row ->> 'unit');
    if v_unit is null then
      raise exception 'Rândul %: unitate de măsură invalidă „%”.', r.n + 1, coalesce(r.row ->> 'unit', '') using errcode = '22023';
    end if;
    v_punit := app.parse_unit(r.row ->> 'purchase_unit');
    begin
      v_pp := app.json_num(r.row, 'purchase_price');
      v_sp := app.json_num(r.row, 'sale_price');
      v_pkg := app.json_num(r.row, 'package_qty');
      v_por := app.json_num(r.row, 'portion_qty');
      v_min := app.json_num(r.row, 'min_stock');
    exception when others then
      raise exception 'Rândul %: %', r.n + 1, sqlerrm using errcode = '22023';
    end;
    if coalesce(v_pp, 0) < 0 or coalesce(v_sp, 0) < 0 or coalesce(v_min, 0) < 0 then
      raise exception 'Rândul %: prețurile și stocul minim nu pot fi negative.', r.n + 1 using errcode = '22023';
    end if;
    if (v_pkg is not null and v_pkg <= 0) or (v_por is not null and v_por <= 0) then
      raise exception 'Rândul %: cantitatea ambalajului și cantitatea porției trebuie să fie mai mari decât zero.', r.n + 1 using errcode = '22023';
    end if;

    -- Categorie (creată automat dacă lipsește)
    if nullif(btrim(coalesce(r.row ->> 'category', '')), '') is null then
      raise exception 'Rândul %: categoria este obligatorie.', r.n + 1 using errcode = '22023';
    end if;
    v_scope := case when v_dept = 'bucatarie' then 'bucatarie' else 'bar' end;
    select id into v_cat from public.categories
     where app.normalize_name(name) = app.normalize_name(r.row ->> 'category')
       and (scope = v_scope or v_dept = 'ambele')
     order by (scope = v_scope) desc limit 1;
    if v_cat is null then
      insert into public.categories (name, scope, sort_order)
      values (app.initcap_first(btrim(r.row ->> 'category')), v_scope,
              coalesce((select max(sort_order) + 1 from public.categories where scope = v_scope), 0))
      returning id into v_cat;
      v_cats := v_cats + 1;
    end if;

    v_sup := null;
    if nullif(btrim(coalesce(r.row ->> 'supplier', '')), '') is not null then
      select id into v_sup from public.suppliers where app.normalize_name(name) = app.normalize_name(r.row ->> 'supplier');
      if v_sup is null then
        insert into public.suppliers (name) values (btrim(r.row ->> 'supplier')) returning id into v_sup;
        v_sups := v_sups + 1;
      end if;
    end if;

    select id into v_existing from public.products
     where name_normalized = app.normalize_name(v_name) or (v_code is not null and upper(code) = v_code)
     limit 1;

    if v_existing is not null then
      if p_mode = 'update' then
        update public.products set
          code = coalesce(v_code, code), name = v_name, category_id = v_cat, department = v_dept, unit = v_unit,
          purchase_unit = coalesce(v_punit, purchase_unit), supplier_id = coalesce(v_sup, supplier_id),
          purchase_price = coalesce(v_pp, purchase_price), sale_price = coalesce(v_sp, sale_price),
          package_qty = coalesce(v_pkg, package_qty), portion_qty = coalesce(v_por, portion_qty),
          min_stock = coalesce(v_min, min_stock)
        where id = v_existing;
        v_updated := v_updated + 1;
      else
        v_skipped := v_skipped + 1;
        v_skipped_list := v_skipped_list || jsonb_build_object('rand', r.n + 1, 'produs', v_name, 'motiv', 'există deja');
      end if;
    else
      insert into public.products (code, name, category_id, department, unit, purchase_unit, supplier_id,
                                   purchase_price, sale_price, package_qty, portion_qty, min_stock, updated_by)
      values (coalesce(v_code, ''), v_name, v_cat, v_dept, v_unit, v_punit, v_sup, v_pp, v_sp,
              coalesce(v_pkg, 1),
              coalesce(v_por, case when v_unit = 'ML' and v_dept <> 'bucatarie' then v_default_portion else 1 end),
              v_min, auth.uid());
      v_inserted := v_inserted + 1;
    end if;
  end loop;

  insert into public.import_history (import_type, file_name, file_hash, rows_total, rows_imported, rows_updated,
                                     rows_skipped, summary, created_by)
  values ('produse', p_file_name, p_file_hash, jsonb_array_length(p_rows), v_inserted, v_updated, v_skipped,
          jsonb_build_object('categorii_noi', v_cats, 'furnizori_noi', v_sups, 'ignorate', v_skipped_list, 'mod', p_mode),
          auth.uid())
  returning id into v_import_id;

  perform app.log_event('Import', 'import_produse', 'import_history', v_import_id, null,
    jsonb_build_object('fisier', p_file_name, 'adaugate', v_inserted, 'actualizate', v_updated, 'ignorate', v_skipped));
  perform app.end_rpc();
  return jsonb_build_object('import_id', v_import_id, 'inserted', v_inserted, 'updated', v_updated,
                            'skipped', v_skipped, 'categories_created', v_cats, 'suppliers_created', v_sups,
                            'skipped_rows', v_skipped_list);
end;
$$;

-- ---------------------------------------------------------------------
-- Import cantități într-un inventar / tură (tot sau nimic)
-- p_module: bar_general | bar_ture | bucatarie
-- p_mode:   set (înlocuiește) | add (adaugă la valoarea existentă)
-- ---------------------------------------------------------------------
create or replace function public.import_inventory_quantities(
  p_module text, p_session_id uuid, p_rows jsonb, p_mode text default 'set',
  p_file_name text default null, p_file_hash text default null, p_force boolean default false,
  p_import_type text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_pid uuid;
  v_allowed text[];
  k text;
  v_val numeric;
  v_updated int := 0; v_added int := 0;
  v_type text := coalesce(p_import_type, 'cantitati_' || p_module);
  v_import_id uuid;
  v_item_id uuid;
begin
  perform app.require_role('administrator');
  if p_mode not in ('set', 'add') then raise exception 'Mod de import invalid.' using errcode = '22023'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Fișierul nu conține rânduri de importat.' using errcode = '22023';
  end if;

  if p_module = 'bar_general' then
    v_allowed := array['stoc_initial', 'intrari', 'iesiri', 'protocol'];
    if not app.can_edit_bar_session(p_session_id) then
      raise exception 'Inventarul selectat este finalizat sau nu există.' using errcode = 'P0001';
    end if;
  elsif p_module = 'bar_ture' then
    v_allowed := array['stoc_initial', 'intrari', 'iesiri_fara_vanzare', 'protocol', 'stoc_final'];
    if not app.can_edit_shift(p_session_id) then
      raise exception 'Tura selectată este închisă sau nu există.' using errcode = 'P0001';
    end if;
  elsif p_module = 'bucatarie' then
    v_allowed := array['stoc_faptic'];
    if not app.can_edit_kitchen(p_session_id) then
      raise exception 'Inventarul selectat este finalizat sau nu există.' using errcode = 'P0001';
    end if;
  else
    raise exception 'Modul necunoscut.' using errcode = '22023';
  end if;

  perform app.check_duplicate_import(v_type, p_file_hash, p_force);
  perform app.begin_rpc('Import: ' || coalesce(p_file_name, 'fișier'), 'import');

  for r in select value as row, ordinality as n from jsonb_array_elements(p_rows) with ordinality loop
    select id into v_pid from public.products
     where (nullif(btrim(r.row ->> 'code'), '') is not null and upper(code) = upper(btrim(r.row ->> 'code')))
        or name_normalized = app.normalize_name(r.row ->> 'name')
     order by (upper(code) = upper(btrim(coalesce(r.row ->> 'code', '')))) desc
     limit 1;
    if v_pid is null then
      raise exception 'Rândul %: produsul „%” nu există în nomenclator.', r.n + 1,
        coalesce(nullif(r.row ->> 'name', ''), r.row ->> 'code') using errcode = '22023';
    end if;

    -- Linia lipsă din inventar este adăugată.
    if p_module = 'bar_general' then
      select id into v_item_id from public.bar_inventory_items where session_id = p_session_id and product_id = v_pid;
      if v_item_id is null then
        insert into public.bar_inventory_items (session_id, product_id, product_name, unit, package_qty, portion_qty)
        values (p_session_id, v_pid, null, null, null, null) returning id into v_item_id;
        v_added := v_added + 1;
      end if;
    elsif p_module = 'bar_ture' then
      select id into v_item_id from public.bar_shift_items where shift_id = p_session_id and product_id = v_pid;
      if v_item_id is null then
        insert into public.bar_shift_items (shift_id, product_id, product_name, unit, package_qty, portion_qty)
        values (p_session_id, v_pid, null, null, null, null) returning id into v_item_id;
        v_added := v_added + 1;
      end if;
    else
      select id into v_item_id from public.kitchen_inventory_items where session_id = p_session_id and product_id = v_pid;
      if v_item_id is null then
        insert into public.kitchen_inventory_items (session_id, product_id, product_name, unit, package_qty)
        values (p_session_id, v_pid, null, null, null) returning id into v_item_id;
        v_added := v_added + 1;
      end if;
    end if;

    foreach k in array v_allowed loop
      if r.row ? k and nullif(btrim(r.row ->> k), '') is not null then
        begin
          v_val := app.json_num(r.row, k);
        exception when others then
          raise exception 'Rândul %: %', r.n + 1, sqlerrm using errcode = '22023';
        end;
        if v_val < 0 then
          raise exception 'Rândul %: cantitatea din coloana „%” nu poate fi negativă.', r.n + 1, k using errcode = '22023';
        end if;
        if p_module = 'bar_general' then
          execute format('update public.bar_inventory_items set %1$I = case when $2 = ''add'' then %1$I + $1 else $1 end where id = $3', k)
            using v_val, p_mode, v_item_id;
        elsif p_module = 'bar_ture' then
          execute format('update public.bar_shift_items set %1$I = case when $2 = ''add'' then coalesce(%1$I, 0) + $1 else $1 end where id = $3', k)
            using v_val, p_mode, v_item_id;
        else
          execute format('update public.kitchen_inventory_items set %1$I = case when $2 = ''add'' then coalesce(%1$I, 0) + $1 else $1 end where id = $3', k)
            using v_val, p_mode, v_item_id;
        end if;
      end if;
    end loop;
    if r.row ? 'purchase_price' and nullif(btrim(r.row ->> 'purchase_price'), '') is not null then
      v_val := app.json_num(r.row, 'purchase_price');
      if v_val < 0 then raise exception 'Rândul %: prețul nu poate fi negativ.', r.n + 1 using errcode = '22023'; end if;
      if p_module = 'bucatarie' then
        update public.kitchen_inventory_items set purchase_price = v_val where id = v_item_id;
      elsif p_module = 'bar_general' then
        update public.bar_inventory_items set purchase_price = v_val where id = v_item_id;
      end if;
    end if;
    v_updated := v_updated + 1;
  end loop;

  insert into public.import_history (import_type, file_name, file_hash, target_id, rows_total, rows_imported,
                                     rows_updated, summary, created_by)
  values (v_type, p_file_name, p_file_hash, p_session_id, jsonb_array_length(p_rows), v_added, v_updated,
          jsonb_build_object('modul', p_module, 'mod', p_mode), auth.uid())
  returning id into v_import_id;
  perform app.log_event('Import', 'import_cantitati', 'import_history', v_import_id, null,
    jsonb_build_object('fisier', p_file_name, 'modul', p_module, 'linii_actualizate', v_updated, 'linii_adaugate', v_added));
  perform app.end_rpc();
  return jsonb_build_object('import_id', v_import_id, 'updated', v_updated, 'added', v_added);
end;
$$;

-- =====================================================================
-- COPII DE SIGURANȚĂ ȘI RESTAURARE
-- =====================================================================

-- Ordinea tabelelor respectă dependențele (cheile străine).
create or replace function app.backup_tables()
returns text[] language sql immutable set search_path = ''
as $$
  select array[
    'app_settings', 'stock_locations', 'categories', 'suppliers', 'products', 'price_history',
    'bar_inventory_sessions', 'bar_inventory_items', 'bar_shifts', 'bar_shift_items',
    'kitchen_inventory_sessions', 'kitchen_inventory_items', 'stock_movements', 'import_history'
  ];
$$;

create or replace function app.build_backup_json()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t text;
  v_tables jsonb := '{}'::jsonb;
  v_counts jsonb := '{}'::jsonb;
  v_rows jsonb;
begin
  foreach t in array app.backup_tables() || array['profiles', 'user_roles', 'audit_logs'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into v_rows;
    v_tables := v_tables || jsonb_build_object(t, v_rows);
    v_counts := v_counts || jsonb_build_object(t, jsonb_array_length(v_rows));
  end loop;
  return jsonb_build_object(
    'format', 'nord-bistro-backup',
    'format_version', 1,
    'created_at', now(),
    'counts', v_counts,
    'restorable_tables', to_jsonb(app.backup_tables()),
    'tables', v_tables
  );
end;
$$;

create or replace function public.create_backup(p_store boolean default false, p_label text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_data jsonb;
  v_id uuid;
begin
  perform app.require_role('administrator');
  v_data := app.build_backup_json();
  if p_store then
    insert into public.backups (kind, label, data, size_bytes, created_by)
    values ('manual', p_label, v_data, octet_length(v_data::text), auth.uid()) returning id into v_id;
  end if;
  perform app.log_event('Backup', 'export_backup', 'backups', v_id, null,
                        jsonb_build_object('stocat_pe_server', p_store, 'inregistrari', v_data -> 'counts'));
  return v_data;
end;
$$;

create or replace function public.validate_backup(p_data jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t text;
  v_errors text[] := '{}';
  v_counts jsonb := '{}'::jsonb;
  v_current jsonb := '{}'::jsonb;
  v_n int;
begin
  perform app.require_role('administrator');
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    return jsonb_build_object('valid', false, 'errors', jsonb_build_array('Fișierul nu este un JSON valid.'));
  end if;
  if p_data ->> 'format' is distinct from 'nord-bistro-backup' then
    v_errors := array_append(v_errors, 'Fișierul nu este o copie de siguranță Nord Bistro.'::text);
  end if;
  if coalesce((p_data ->> 'format_version')::int, 0) <> 1 then
    v_errors := array_append(v_errors, 'Versiune de format incompatibilă.'::text);
  end if;
  if jsonb_typeof(p_data -> 'tables') <> 'object' then
    v_errors := array_append(v_errors, 'Lipsește secțiunea „tables”.'::text);
  else
    foreach t in array app.backup_tables() loop
      if jsonb_typeof(p_data -> 'tables' -> t) is distinct from 'array' then
        v_errors := array_append(v_errors, format('Lipsește tabelul „%s”.', t)::text);
      else
        v_counts := v_counts || jsonb_build_object(t, jsonb_array_length(p_data -> 'tables' -> t));
      end if;
      execute format('select count(*) from public.%I', t) into v_n;
      v_current := v_current || jsonb_build_object(t, v_n);
    end loop;
  end if;
  return jsonb_build_object('valid', cardinality(v_errors) = 0, 'errors', to_jsonb(v_errors),
                            'counts', v_counts, 'current_counts', v_current,
                            'created_at', p_data -> 'created_at');
end;
$$;

create or replace function public.restore_backup(p_data jsonb, p_confirmation text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_check jsonb;
  v_pre uuid;
  v_pre_data jsonb;
  t text;
  v_cols text;
  v_sel text;
  v_tables text[] := app.backup_tables();
  i int;
  v_counts jsonb := '{}'::jsonb;
  v_n int;
begin
  perform app.require_role('administrator');
  if p_confirmation is distinct from 'RESTAURARE' then
    raise exception 'Confirmare lipsă. Introduceți cuvântul RESTAURARE pentru a confirma.' using errcode = '22023';
  end if;
  v_check := public.validate_backup(p_data);
  if not (v_check ->> 'valid')::boolean then
    raise exception 'Copie de siguranță invalidă: %', v_check -> 'errors' using errcode = '22023';
  end if;

  -- 1) Copie automată a datelor curente înainte de înlocuire.
  v_pre_data := app.build_backup_json();
  insert into public.backups (kind, label, data, size_bytes, created_by)
  values ('pre_restaurare', 'Automat înainte de restaurare', v_pre_data, octet_length(v_pre_data::text), auth.uid())
  returning id into v_pre;

  -- 2) Înlocuire în ordinea inversă a dependențelor (triggerele de protecție sunt suspendate doar în această tranzacție).
  perform set_config('app.restoring', 'on', true);
  for i in reverse cardinality(v_tables) .. 1 loop
    execute format('delete from public.%I where true', v_tables[i]);
  end loop;

  foreach t in array v_tables loop
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum),
           string_agg(
             case
               when t = 'bar_shifts' and a.attname = 'barman_id'
                 then 'case when exists (select 1 from public.profiles pr where pr.id = r.barman_id) then r.barman_id end'
               else 'r.' || quote_ident(a.attname)
             end, ', ' order by a.attnum)
      into v_cols, v_sel
      from pg_attribute a
     where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
    execute format('insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1) r',
                   t, v_cols, v_sel, t)
      using p_data -> 'tables' -> t;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object(t, v_n);
  end loop;

  perform setval('public.product_code_seq',
    greatest(coalesce((select max(nullif(regexp_replace(code, '\D', '', 'g'), '')::bigint)
                         from public.products where code ~ '^(BAR|BUC)-\d+$'), 0), 1));
  perform set_config('app.restoring', 'off', true);

  perform app.log_event('Backup', 'restaurare', 'backups', v_pre, null,
                        jsonb_build_object('inregistrari_restaurate', v_counts, 'backup_din', p_data -> 'created_at'),
                        'Restaurare din copie de siguranță');
  return jsonb_build_object('restored', v_counts, 'pre_restore_backup_id', v_pre);
end;
$$;

create or replace function public.get_stored_backup(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform app.require_role('administrator');
  return (select data from public.backups where id = p_id);
end;
$$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
