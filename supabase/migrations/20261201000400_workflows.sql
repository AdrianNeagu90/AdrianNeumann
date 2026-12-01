-- =====================================================================
-- Migrare 004: fluxuri de lucru tranzacționale (RPC)
-- Toate funcțiile verifică rolul apelantului înainte de orice operațiune.
-- =====================================================================

create or replace function app.setting_int(p_key text, p_default int)
returns int language sql stable security definer set search_path = ''
as $$
  select coalesce((select (value #>> '{}')::int from public.app_settings where key = p_key), p_default);
$$;

create or replace function app.setting_text(p_key text, p_default text)
returns text language sql stable security definer set search_path = ''
as $$
  select coalesce((select value #>> '{}' from public.app_settings where key = p_key), p_default);
$$;

create or replace function app.location_id(p_code text)
returns uuid language sql stable security definer set search_path = ''
as $$ select id from public.stock_locations where code = p_code; $$;

create or replace function app.today_ro()
returns date language sql stable set search_path = ''
as $$ select (now() at time zone 'Europe/Bucharest')::date; $$;

grant execute on function app.setting_int(text, int), app.setting_text(text, text),
  app.location_id(text), app.today_ro() to authenticated;

-- =====================================================================
-- TURE BAR
-- =====================================================================

create or replace function public.start_shift(
  p_start_date date,
  p_end_date date,
  p_notes text default null,
  p_barman_name text default null,
  p_client_request_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
  v_id uuid;
  v_prev public.bar_shifts;
  v_conflict public.bar_shifts;
  v_name text;
  v_max int;
begin
  v_role := app.require_role('administrator', 'barman');

  -- Protecție împotriva trimiterilor duplicate (dublu clic / reîncercare offline).
  if p_client_request_id is not null then
    select id into v_id from public.bar_shifts where client_request_id = p_client_request_id;
    if found then return v_id; end if;
  end if;

  if p_start_date is null or p_end_date is null then
    raise exception 'Data de început și data de sfârșit a turei sunt obligatorii.' using errcode = '22023';
  end if;
  if p_end_date < p_start_date then
    raise exception 'Data de sfârșit a turei nu poate fi înaintea datei de început.' using errcode = '22023';
  end if;
  v_max := app.setting_int('shift_max_days', 7);
  if p_end_date - p_start_date + 1 > v_max then
    raise exception 'Durata turei depășește maximul configurat de % zile.', v_max using errcode = '22023';
  end if;

  if exists (select 1 from public.bar_shifts where status in ('deschisa', 'in_desfasurare')) then
    raise exception 'Există deja o tură activă. Închideți tura curentă înainte de a deschide una nouă.' using errcode = 'P0001';
  end if;

  select * into v_conflict from public.bar_shifts s
  where (p_start_date < s.end_date and p_end_date > s.start_date) or p_start_date = s.start_date
  order by s.start_date limit 1;
  if found then
    raise exception 'Perioada selectată se suprapune cu tura din %–% (%).',
      to_char(v_conflict.start_date, 'DD.MM.YYYY'), to_char(v_conflict.end_date, 'DD.MM.YYYY'), v_conflict.barman_name
      using errcode = 'P0001';
  end if;

  if exists (select 1 from public.bar_shifts where start_date > p_start_date) then
    raise exception 'Există ture ulterioare datei selectate. Turele trebuie deschise în ordine cronologică.' using errcode = 'P0001';
  end if;

  select * into v_prev from public.bar_shifts
  where status in ('inchisa', 'redeschisa') and start_date <= p_start_date
  order by start_date desc, opened_at desc limit 1;

  v_name := coalesce(nullif(btrim(p_barman_name), ''),
                     (select nullif(full_name, '') from public.profiles where id = auth.uid()),
                     'Barman');

  perform app.begin_rpc(null, 'pornire_tura');

  insert into public.bar_shifts (barman_id, barman_name, start_date, end_date, notes, previous_shift_id,
                                 needs_reconciliation, client_request_id, updated_by)
  values (auth.uid(), v_name, p_start_date, p_end_date, nullif(btrim(p_notes), ''), v_prev.id,
          coalesce(v_prev.status = 'redeschisa', false), p_client_request_id, auth.uid())
  returning id into v_id;

  -- Stocul de început = stocul final din tura anterioară finalizată.
  insert into public.bar_shift_items (shift_id, product_id, product_name, category_name, unit,
                                      stoc_initial, stoc_initial_original, package_qty, portion_qty)
  select v_id, p.id, null, null, null,
         coalesce(pi.stoc_final, 0), coalesce(pi.stoc_final, 0), null, null
  from public.products p
  left join public.bar_shift_items pi on pi.shift_id = v_prev.id and pi.product_id = p.id
  where (p.department in ('bar', 'ambele') and p.active and p.archived_at is null)
     or coalesce(pi.stoc_final, 0) <> 0;

  perform app.end_rpc();
  return v_id;
end;
$$;

-- Adaugă în tura curentă produsele noi (create după deschiderea turei).
create or replace function public.sync_shift_products(p_shift_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count int;
begin
  perform app.require_role('administrator', 'barman');
  if not app.can_edit_shift(p_shift_id) then
    raise exception 'Tura nu poate fi modificată.' using errcode = '42501';
  end if;
  perform app.begin_rpc(null, 'adaugare_produse_tura');
  insert into public.bar_shift_items (shift_id, product_id, product_name, unit, stoc_initial, stoc_initial_original, package_qty, portion_qty)
  select p_shift_id, p.id, null, null, 0, 0, null, null
  from public.products p
  where p.department in ('bar', 'ambele') and p.active and p.archived_at is null
    and not exists (select 1 from public.bar_shift_items i where i.shift_id = p_shift_id and i.product_id = p.id);
  get diagnostics v_count = row_count;
  perform app.end_rpc();
  return v_count;
end;
$$;

-- Corecția stocului de început (cu motiv obligatoriu, înregistrată în audit).
create or replace function public.correct_shift_opening(
  p_item_id uuid, p_value numeric, p_reason text, p_expected_version integer default null
)
returns public.bar_shift_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.bar_shift_items;
begin
  perform app.require_role('administrator', 'barman');
  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'Motivul corecției este obligatoriu.' using errcode = '22023';
  end if;
  if p_value is null or p_value < 0 then
    raise exception 'Stocul de început trebuie să fie un număr pozitiv sau zero.' using errcode = '22023';
  end if;
  select * into v_item from public.bar_shift_items where id = p_item_id for update;
  if not found then
    raise exception 'Linia de tură nu există.' using errcode = 'P0002';
  end if;
  if not app.can_edit_shift(v_item.shift_id) then
    raise exception 'Tura nu poate fi modificată.' using errcode = '42501';
  end if;
  if p_expected_version is not null and v_item.version <> p_expected_version then
    raise exception 'Linia a fost modificată între timp de alt utilizator. Reîncărcați datele.' using errcode = '40001';
  end if;
  perform app.begin_rpc(btrim(p_reason), 'corectie_stoc_inceput');
  update public.bar_shift_items set stoc_initial = p_value where id = p_item_id returning * into v_item;
  perform app.end_rpc();
  return v_item;
end;
$$;

create or replace function app.shift_discrepancy_count(p_shift_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int
  from public.bar_shifts s
  join public.bar_shift_items cur on cur.shift_id = s.id
  left join public.bar_shift_items prev on prev.shift_id = s.previous_shift_id and prev.product_id = cur.product_id
  where s.id = p_shift_id and s.previous_shift_id is not null
    and cur.stoc_initial <> coalesce(prev.stoc_final, 0);
$$;

create or replace function public.close_shift(p_shift_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
  v_shift public.bar_shifts;
  v_missing int;
  v_first boolean;
  v_next public.bar_shifts;
  v_disc int := 0;
  v_loc uuid := app.location_id('BAR_TURE');
  v_totals jsonb;
begin
  v_role := app.require_role('administrator', 'barman');
  select * into v_shift from public.bar_shifts where id = p_shift_id for update;
  if not found then
    raise exception 'Tura nu există.' using errcode = 'P0002';
  end if;
  if v_shift.status = 'inchisa' then
    -- Trimitere duplicată: tura este deja închisă.
    return jsonb_build_object('status', 'inchisa', 'already_closed', true, 'shift_id', p_shift_id);
  end if;
  if v_role = 'barman' and v_shift.status not in ('deschisa', 'in_desfasurare') then
    raise exception 'Doar administratorul poate închide o tură redeschisă.' using errcode = '42501';
  end if;

  select count(*) into v_missing from public.bar_shift_items where shift_id = p_shift_id and stoc_final is null;
  if v_missing > 0 then
    raise exception 'Nu se poate închide tura: % produse nu au stocul final completat.', v_missing using errcode = 'P0001';
  end if;

  v_first := v_shift.closed_at is null;
  perform app.begin_rpc(null, 'inchidere_tura');

  -- La prima închidere se salvează prețurile valabile în acel moment.
  if v_first then
    update public.bar_shift_items i
       set purchase_price = p.purchase_price, package_qty = p.package_qty,
           sale_price = p.sale_price, portion_qty = p.portion_qty
      from public.products p
     where p.id = i.product_id and i.shift_id = p_shift_id
       and (i.purchase_price is distinct from p.purchase_price or i.package_qty is distinct from p.package_qty
            or i.sale_price is distinct from p.sale_price or i.portion_qty is distinct from p.portion_qty);
  end if;

  update public.bar_shifts
     set status = 'inchisa', closed_at = now(), closed_by = auth.uid()
   where id = p_shift_id;

  -- Registrul de mișcări (o singură înregistrare per sursă/produs/tip).
  delete from public.stock_movements where source_table = 'bar_shifts' and source_id = p_shift_id;
  insert into public.stock_movements (location_id, product_id, movement_type, quantity, unit_cost, unit_price,
                                      movement_date, source_table, source_id, created_by)
  select v_loc, i.product_id, m.t::public.movement_type, m.q,
         i.purchase_price / i.package_qty, i.sale_price / i.portion_qty,
         v_shift.end_date, 'bar_shifts', p_shift_id, auth.uid()
  from public.bar_shift_items i
  cross join lateral (values
    ('intrare', i.intrari), ('protocol', i.protocol),
    ('iesire_fara_vanzare', i.iesiri_fara_vanzare), ('vanzare', i.cantitate_vanduta)
  ) as m(t, q)
  where i.shift_id = p_shift_id and m.q is not null and m.q <> 0;

  -- Tura următoare (dacă există) NU este suprascrisă: se semnalează diferențele.
  select * into v_next from public.bar_shifts where previous_shift_id = p_shift_id order by start_date limit 1;
  if found then
    v_disc := app.shift_discrepancy_count(v_next.id);
    update public.bar_shifts set needs_reconciliation = (v_disc > 0) where id = v_next.id;
  end if;
  update public.bar_shifts set needs_reconciliation = false
   where id = p_shift_id and needs_reconciliation and app.shift_discrepancy_count(p_shift_id) = 0;

  select jsonb_build_object(
    'total_vanzari', coalesce(sum(valoare_vanduta), 0),
    'total_protocol_valoare', coalesce(sum(valoare_protocol), 0),
    'produse', count(*),
    'diferente_negative', count(*) filter (where cantitate_vanduta < 0)
  ) into v_totals
  from public.bar_shift_items where shift_id = p_shift_id;

  perform app.end_rpc();
  return jsonb_build_object('status', 'inchisa', 'shift_id', p_shift_id, 'next_shift_id', v_next.id,
                            'discrepancies', v_disc, 'totals', v_totals);
end;
$$;

create or replace function public.reopen_shift(p_shift_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_shift public.bar_shifts;
begin
  perform app.require_role('administrator');
  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'Motivul redeschiderii este obligatoriu.' using errcode = '22023';
  end if;
  select * into v_shift from public.bar_shifts where id = p_shift_id for update;
  if not found then raise exception 'Tura nu există.' using errcode = 'P0002'; end if;
  if v_shift.status <> 'inchisa' then
    raise exception 'Doar turele închise pot fi redeschise.' using errcode = 'P0001';
  end if;
  perform app.begin_rpc(btrim(p_reason), 'redeschidere_tura');
  update public.bar_shifts
     set status = 'redeschisa', reopened_at = now(), reopened_by = auth.uid(), reopen_reason = btrim(p_reason)
   where id = p_shift_id;
  delete from public.stock_movements where source_table = 'bar_shifts' and source_id = p_shift_id;
  perform app.end_rpc();
end;
$$;

-- Diferențe între stocul final al turei anterioare și stocul de început al turei date.
create or replace function public.shift_discrepancies(p_shift_id uuid)
returns table (
  product_id uuid, product_name text, unit public.unit_measure,
  stoc_final_anterior numeric, stoc_inceput_curent numeric, diferenta numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_role('administrator', 'manager');
  return query
  select cur.product_id, cur.product_name, cur.unit,
         coalesce(prev.stoc_final, 0), cur.stoc_initial, cur.stoc_initial - coalesce(prev.stoc_final, 0)
  from public.bar_shifts s
  join public.bar_shift_items cur on cur.shift_id = s.id
  left join public.bar_shift_items prev on prev.shift_id = s.previous_shift_id and prev.product_id = cur.product_id
  where s.id = p_shift_id and s.previous_shift_id is not null
    and cur.stoc_initial <> coalesce(prev.stoc_final, 0)
  order by cur.product_name;
end;
$$;

-- Reconciliere: „aplica” = preia stocul final al turei anterioare; „accepta” = păstrează valorile (cu motiv).
create or replace function public.reconcile_shift(
  p_shift_id uuid, p_mode text, p_reason text, p_product_ids uuid[] default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.bar_shifts;
  v_count int := 0;
begin
  perform app.require_role('administrator');
  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'Motivul reconcilierii este obligatoriu.' using errcode = '22023';
  end if;
  select * into v_shift from public.bar_shifts where id = p_shift_id for update;
  if not found then raise exception 'Tura nu există.' using errcode = 'P0002'; end if;
  if p_mode not in ('aplica', 'accepta') then
    raise exception 'Mod de reconciliere invalid.' using errcode = '22023';
  end if;
  perform app.begin_rpc(btrim(p_reason), 'reconciliere_tura');
  if p_mode = 'aplica' then
    if v_shift.status = 'inchisa' then
      raise exception 'Tura este închisă. Redeschideți-o pentru a aplica reconcilierea.' using errcode = 'P0001';
    end if;
    update public.bar_shift_items cur
       set stoc_initial = coalesce(prev.stoc_final, 0), stoc_initial_original = coalesce(prev.stoc_final, 0)
      from public.bar_shift_items prev
     where cur.shift_id = p_shift_id and prev.shift_id = v_shift.previous_shift_id
       and prev.product_id = cur.product_id
       and cur.stoc_initial <> coalesce(prev.stoc_final, 0)
       and (p_product_ids is null or cur.product_id = any (p_product_ids));
    get diagnostics v_count = row_count;
    update public.bar_shifts set needs_reconciliation = (app.shift_discrepancy_count(p_shift_id) > 0) where id = p_shift_id;
  else
    perform app.log_event('Bar – Ture', 'reconciliere_acceptata', 'bar_shifts', p_shift_id, null,
                          jsonb_build_object('diferente', app.shift_discrepancy_count(p_shift_id)), btrim(p_reason));
    update public.bar_shifts set needs_reconciliation = false where id = p_shift_id;
  end if;
  perform app.end_rpc();
  return v_count;
end;
$$;

-- =====================================================================
-- BAR – STOC GENERAL
-- =====================================================================

create or replace function public.create_bar_session(p_date date, p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_prev public.bar_inventory_sessions;
begin
  perform app.require_role('administrator');
  if p_date is null then raise exception 'Data inventarului este obligatorie.' using errcode = '22023'; end if;
  select id into v_id from public.bar_inventory_sessions where inventory_date = p_date;
  if found then
    raise exception 'Există deja un inventar de bar pentru data %.', to_char(p_date, 'DD.MM.YYYY') using errcode = '23505';
  end if;
  select * into v_prev from public.bar_inventory_sessions
   where inventory_date < p_date and status in ('finalizat', 'redeschis')
   order by inventory_date desc limit 1;

  perform app.begin_rpc(null, 'creare_inventar');
  insert into public.bar_inventory_sessions (inventory_date, notes, previous_session_id, created_by, updated_by)
  values (p_date, nullif(btrim(p_notes), ''), v_prev.id, auth.uid(), auth.uid())
  returning id into v_id;

  -- Report: stocul final al perioadei anterioare devine stoc inițial.
  insert into public.bar_inventory_items (session_id, product_id, product_name, unit, stoc_initial, package_qty, portion_qty)
  select v_id, p.id, null, null, greatest(coalesce(pi.stoc_final, 0), 0), null, null
  from public.products p
  left join public.bar_inventory_items pi on pi.session_id = v_prev.id and pi.product_id = p.id
  where (p.department in ('bar', 'ambele') and p.active and p.archived_at is null)
     or coalesce(pi.stoc_final, 0) <> 0;

  -- Stocurile finale negative nu sunt transformate în zero în tăcere: se marchează pentru verificare.
  if exists (select 1 from public.bar_inventory_items where session_id = v_prev.id and stoc_final < 0) then
    update public.bar_inventory_sessions set needs_reconciliation = true where id = v_id;
  end if;
  perform app.end_rpc();
  return v_id;
end;
$$;

create or replace function app.bar_session_discrepancy_count(p_session_id uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::int
  from public.bar_inventory_sessions s
  join public.bar_inventory_items cur on cur.session_id = s.id
  left join public.bar_inventory_items prev on prev.session_id = s.previous_session_id and prev.product_id = cur.product_id
  where s.id = p_session_id and s.previous_session_id is not null
    and cur.stoc_initial <> coalesce(prev.stoc_final, 0);
$$;

create or replace function public.bar_session_discrepancies(p_session_id uuid)
returns table (
  product_id uuid, product_name text, unit public.unit_measure,
  stoc_final_anterior numeric, stoc_initial_curent numeric, diferenta numeric
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform app.require_role('administrator', 'manager');
  return query
  select cur.product_id, cur.product_name, cur.unit, coalesce(prev.stoc_final, 0), cur.stoc_initial,
         cur.stoc_initial - coalesce(prev.stoc_final, 0)
  from public.bar_inventory_sessions s
  join public.bar_inventory_items cur on cur.session_id = s.id
  left join public.bar_inventory_items prev on prev.session_id = s.previous_session_id and prev.product_id = cur.product_id
  where s.id = p_session_id and s.previous_session_id is not null
    and cur.stoc_initial <> coalesce(prev.stoc_final, 0)
  order by cur.product_name;
end;
$$;

create or replace function public.finalize_bar_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.bar_inventory_sessions;
  v_next public.bar_inventory_sessions;
  v_disc int := 0;
  v_neg int;
  v_loc uuid := app.location_id('BAR_GENERAL');
begin
  perform app.require_role('administrator');
  select * into v_s from public.bar_inventory_sessions where id = p_session_id for update;
  if not found then raise exception 'Inventarul nu există.' using errcode = 'P0002'; end if;
  if v_s.status = 'finalizat' then
    return jsonb_build_object('status', 'finalizat', 'already_finalized', true);
  end if;
  perform app.begin_rpc(null, 'finalizare_inventar');

  if v_s.finalized_at is null then
    update public.bar_inventory_items i
       set purchase_price = p.purchase_price, package_qty = p.package_qty,
           sale_price = p.sale_price, portion_qty = p.portion_qty, min_stock = p.min_stock
      from public.products p
     where p.id = i.product_id and i.session_id = p_session_id
       and (i.purchase_price is distinct from p.purchase_price or i.package_qty is distinct from p.package_qty
            or i.sale_price is distinct from p.sale_price or i.portion_qty is distinct from p.portion_qty
            or i.min_stock is distinct from p.min_stock);
  end if;

  update public.bar_inventory_sessions
     set status = 'finalizat', finalized_at = now(), finalized_by = auth.uid()
   where id = p_session_id;

  delete from public.stock_movements where source_table = 'bar_inventory_sessions' and source_id = p_session_id;
  insert into public.stock_movements (location_id, product_id, movement_type, quantity, unit_cost, unit_price,
                                      movement_date, source_table, source_id, created_by)
  select v_loc, i.product_id, m.t::public.movement_type, m.q,
         i.purchase_price / i.package_qty, i.sale_price / i.portion_qty,
         v_s.inventory_date, 'bar_inventory_sessions', p_session_id, auth.uid()
  from public.bar_inventory_items i
  cross join lateral (values ('intrare', i.intrari), ('iesire', i.iesiri), ('protocol', i.protocol)) as m(t, q)
  where i.session_id = p_session_id and m.q <> 0;

  select * into v_next from public.bar_inventory_sessions
   where inventory_date > v_s.inventory_date order by inventory_date limit 1;
  if found then
    if v_next.previous_session_id is distinct from p_session_id then
      update public.bar_inventory_sessions set previous_session_id = p_session_id where id = v_next.id;
    end if;
    v_disc := app.bar_session_discrepancy_count(v_next.id);
    update public.bar_inventory_sessions set needs_reconciliation = (v_disc > 0) where id = v_next.id;
  end if;

  select count(*) into v_neg from public.bar_inventory_items where session_id = p_session_id and stoc_final < 0;
  perform app.end_rpc();
  return jsonb_build_object('status', 'finalizat', 'next_session_id', v_next.id, 'discrepancies', v_disc,
                            'negative_items', v_neg);
end;
$$;

create or replace function public.reopen_bar_session(p_session_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_s public.bar_inventory_sessions;
begin
  perform app.require_role('administrator');
  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'Motivul redeschiderii este obligatoriu.' using errcode = '22023';
  end if;
  select * into v_s from public.bar_inventory_sessions where id = p_session_id for update;
  if not found then raise exception 'Inventarul nu există.' using errcode = 'P0002'; end if;
  if v_s.status <> 'finalizat' then
    raise exception 'Doar inventarele finalizate pot fi redeschise.' using errcode = 'P0001';
  end if;
  perform app.begin_rpc(btrim(p_reason), 'redeschidere_inventar');
  update public.bar_inventory_sessions
     set status = 'redeschis', reopened_at = now(), reopened_by = auth.uid(), reopen_reason = btrim(p_reason)
   where id = p_session_id;
  delete from public.stock_movements where source_table = 'bar_inventory_sessions' and source_id = p_session_id;
  perform app.end_rpc();
end;
$$;

create or replace function public.reconcile_bar_session(p_session_id uuid, p_mode text, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.bar_inventory_sessions;
  v_count int := 0;
begin
  perform app.require_role('administrator');
  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'Motivul reconcilierii este obligatoriu.' using errcode = '22023';
  end if;
  if p_mode not in ('aplica', 'accepta') then
    raise exception 'Mod de reconciliere invalid.' using errcode = '22023';
  end if;
  select * into v_s from public.bar_inventory_sessions where id = p_session_id for update;
  if not found then raise exception 'Inventarul nu există.' using errcode = 'P0002'; end if;
  perform app.begin_rpc(btrim(p_reason), 'reconciliere_inventar');
  if p_mode = 'aplica' then
    if v_s.status = 'finalizat' then
      raise exception 'Inventarul este finalizat. Redeschideți-l pentru a aplica reconcilierea.' using errcode = 'P0001';
    end if;
    update public.bar_inventory_items cur
       set stoc_initial = greatest(coalesce(prev.stoc_final, 0), 0)
      from public.bar_inventory_items prev
     where cur.session_id = p_session_id and prev.session_id = v_s.previous_session_id
       and prev.product_id = cur.product_id and cur.stoc_initial <> coalesce(prev.stoc_final, 0)
       and coalesce(prev.stoc_final, 0) >= 0;
    get diagnostics v_count = row_count;
    update public.bar_inventory_sessions set needs_reconciliation = (app.bar_session_discrepancy_count(p_session_id) > 0)
     where id = p_session_id;
  else
    perform app.log_event('Bar – Stoc general', 'reconciliere_acceptata', 'bar_inventory_sessions', p_session_id, null,
                          jsonb_build_object('diferente', app.bar_session_discrepancy_count(p_session_id)), btrim(p_reason));
    update public.bar_inventory_sessions set needs_reconciliation = false where id = p_session_id;
  end if;
  perform app.end_rpc();
  return v_count;
end;
$$;

-- =====================================================================
-- BUCĂTĂRIE
-- =====================================================================

create or replace function public.create_kitchen_session(p_date date, p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
  v_id uuid;
  v_prev uuid;
begin
  v_role := app.require_role('administrator', 'bucatarie');
  if p_date is null then raise exception 'Data inventarului este obligatorie.' using errcode = '22023'; end if;
  if v_role = 'bucatarie' and p_date <> date_trunc('month', app.today_ro())::date then
    raise exception 'Personalul de bucătărie poate crea doar inventarul din prima zi a lunii curente. Pentru alte date contactați administratorul.' using errcode = '42501';
  end if;
  select id into v_id from public.kitchen_inventory_sessions where inventory_date = p_date;
  if found then
    raise exception 'Există deja un inventar de bucătărie pentru data %.', to_char(p_date, 'DD.MM.YYYY') using errcode = '23505';
  end if;
  select id into v_prev from public.kitchen_inventory_sessions
   where inventory_date < p_date and status = 'finalizat' order by inventory_date desc limit 1;

  perform app.begin_rpc(null, 'creare_inventar');
  insert into public.kitchen_inventory_sessions (inventory_date, notes, previous_session_id, created_by, updated_by)
  values (p_date, nullif(btrim(p_notes), ''), v_prev, auth.uid(), auth.uid())
  returning id into v_id;

  -- Cantitățile rămân necompletate (NULL) până la numărare; prețurile sunt cele mai recente.
  insert into public.kitchen_inventory_items (session_id, product_id, product_name, unit, stoc_faptic, package_qty)
  select v_id, p.id, null, null, null, null
  from public.products p
  where p.department in ('bucatarie', 'ambele') and p.active and p.archived_at is null;
  perform app.end_rpc();
  return v_id;
end;
$$;

create or replace function public.finalize_kitchen_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
  v_s public.kitchen_inventory_sessions;
  v_missing int;
  v_total numeric;
  v_loc uuid := app.location_id('BUCATARIE');
begin
  v_role := app.require_role('administrator', 'bucatarie');
  select * into v_s from public.kitchen_inventory_sessions where id = p_session_id for update;
  if not found then raise exception 'Inventarul nu există.' using errcode = 'P0002'; end if;
  if v_s.status = 'finalizat' then
    return jsonb_build_object('status', 'finalizat', 'already_finalized', true);
  end if;
  if v_role = 'bucatarie' and v_s.status <> 'ciorna' then
    raise exception 'Doar administratorul poate finaliza un inventar redeschis.' using errcode = '42501';
  end if;
  select count(*) into v_missing from public.kitchen_inventory_items where session_id = p_session_id and stoc_faptic is null;
  if v_missing > 0 then
    raise exception 'Nu se poate finaliza inventarul: % produse nu au cantitatea completată.', v_missing using errcode = 'P0001';
  end if;
  perform app.begin_rpc(null, 'finalizare_inventar');
  update public.kitchen_inventory_sessions
     set status = 'finalizat', finalized_at = now(), finalized_by = auth.uid()
   where id = p_session_id;
  delete from public.stock_movements where source_table = 'kitchen_inventory_sessions' and source_id = p_session_id;
  insert into public.stock_movements (location_id, product_id, movement_type, quantity, unit_cost,
                                      movement_date, source_table, source_id, created_by)
  select v_loc, i.product_id, 'inventar', i.stoc_faptic, i.purchase_price / i.package_qty,
         v_s.inventory_date, 'kitchen_inventory_sessions', p_session_id, auth.uid()
  from public.kitchen_inventory_items i where i.session_id = p_session_id;
  select coalesce(sum(valoare_stoc), 0) into v_total from public.kitchen_inventory_items where session_id = p_session_id;
  perform app.end_rpc();
  return jsonb_build_object('status', 'finalizat', 'total', v_total);
end;
$$;

create or replace function public.reopen_kitchen_session(p_session_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_s public.kitchen_inventory_sessions;
begin
  perform app.require_role('administrator');
  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'Motivul redeschiderii este obligatoriu.' using errcode = '22023';
  end if;
  select * into v_s from public.kitchen_inventory_sessions where id = p_session_id for update;
  if not found then raise exception 'Inventarul nu există.' using errcode = 'P0002'; end if;
  if v_s.status <> 'finalizat' then
    raise exception 'Doar inventarele finalizate pot fi redeschise.' using errcode = 'P0001';
  end if;
  perform app.begin_rpc(btrim(p_reason), 'redeschidere_inventar');
  update public.kitchen_inventory_sessions
     set status = 'redeschis', reopened_at = now(), reopened_by = auth.uid(), reopen_reason = btrim(p_reason)
   where id = p_session_id;
  delete from public.stock_movements where source_table = 'kitchen_inventory_sessions' and source_id = p_session_id;
  perform app.end_rpc();
end;
$$;

-- =====================================================================
-- Utilitare comune: sincronizare produse, actualizare prețuri în ciorne
-- =====================================================================

create or replace function public.sync_inventory_products(p_module text, p_session_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count int := 0;
begin
  if p_module = 'bar_general' then
    perform app.require_role('administrator');
    if not app.can_edit_bar_session(p_session_id) then
      raise exception 'Inventarul nu poate fi modificat.' using errcode = '42501';
    end if;
    perform app.begin_rpc(null, 'adaugare_produse');
    insert into public.bar_inventory_items (session_id, product_id, product_name, unit, package_qty, portion_qty)
    select p_session_id, p.id, null, null, null, null from public.products p
    where p.department in ('bar', 'ambele') and p.active and p.archived_at is null
      and not exists (select 1 from public.bar_inventory_items i where i.session_id = p_session_id and i.product_id = p.id);
    get diagnostics v_count = row_count;
  elsif p_module = 'bucatarie' then
    perform app.require_role('administrator', 'bucatarie');
    if not app.can_edit_kitchen(p_session_id) then
      raise exception 'Inventarul nu poate fi modificat.' using errcode = '42501';
    end if;
    perform app.begin_rpc(null, 'adaugare_produse');
    insert into public.kitchen_inventory_items (session_id, product_id, product_name, unit, package_qty)
    select p_session_id, p.id, null, null, null from public.products p
    where p.department in ('bucatarie', 'ambele') and p.active and p.archived_at is null
      and not exists (select 1 from public.kitchen_inventory_items i where i.session_id = p_session_id and i.product_id = p.id);
    get diagnostics v_count = row_count;
  elsif p_module = 'bar_ture' then
    return public.sync_shift_products(p_session_id);
  else
    raise exception 'Modul necunoscut.' using errcode = '22023';
  end if;
  perform app.end_rpc();
  return v_count;
end;
$$;

create or replace function public.refresh_inventory_prices(p_module text, p_session_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count int := 0;
begin
  perform app.require_role('administrator');
  perform app.begin_rpc('Actualizare prețuri din nomenclator', 'actualizare_preturi');
  if p_module = 'bar_general' then
    if not app.can_edit_bar_session(p_session_id) then raise exception 'Inventarul nu poate fi modificat.' using errcode = '42501'; end if;
    update public.bar_inventory_items i set purchase_price = p.purchase_price, package_qty = p.package_qty,
           sale_price = p.sale_price, portion_qty = p.portion_qty, min_stock = p.min_stock
      from public.products p
     where p.id = i.product_id and i.session_id = p_session_id
       and (i.purchase_price is distinct from p.purchase_price or i.package_qty is distinct from p.package_qty
            or i.sale_price is distinct from p.sale_price or i.portion_qty is distinct from p.portion_qty
            or i.min_stock is distinct from p.min_stock);
  elsif p_module = 'bucatarie' then
    if not app.can_edit_kitchen(p_session_id) then raise exception 'Inventarul nu poate fi modificat.' using errcode = '42501'; end if;
    update public.kitchen_inventory_items i set purchase_price = p.purchase_price, package_qty = p.package_qty
      from public.products p
     where p.id = i.product_id and i.session_id = p_session_id
       and (i.purchase_price is distinct from p.purchase_price or i.package_qty is distinct from p.package_qty);
  elsif p_module = 'bar_ture' then
    if not app.can_edit_shift(p_session_id) then raise exception 'Tura nu poate fi modificată.' using errcode = '42501'; end if;
    update public.bar_shift_items i set purchase_price = p.purchase_price, package_qty = p.package_qty,
           sale_price = p.sale_price, portion_qty = p.portion_qty
      from public.products p
     where p.id = i.product_id and i.shift_id = p_session_id
       and (i.purchase_price is distinct from p.purchase_price or i.package_qty is distinct from p.package_qty
            or i.sale_price is distinct from p.sale_price or i.portion_qty is distinct from p.portion_qty);
  else
    raise exception 'Modul necunoscut.' using errcode = '22023';
  end if;
  get diagnostics v_count = row_count;
  perform app.end_rpc();
  return v_count;
end;
$$;

-- Revocăm execuția implicită pentru PUBLIC/anon pe toate funcțiile publice; o acordăm doar utilizatorilor autentificați.
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
