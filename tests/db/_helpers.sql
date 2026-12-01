-- Utilitare de test (create în tranzacție, anulate la final).
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = notice;
create schema if not exists tests;
grant usage on schema tests to authenticated, anon;

create or replace function tests.as_user(p_email text) returns void language plpgsql security definer as $$
declare v uuid;
begin
  select id into v from auth.users where email = p_email;
  if v is null then raise exception 'Utilizator de test inexistent: %', p_email; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated', 'email', p_email)::text, true);
  perform set_config('request.jwt.claim.sub', v::text, true);
end $$;

create or replace function tests.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if p_cond is distinct from true then raise exception 'FAIL: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;

create or replace function tests.eq(p_got anyelement, p_expected anyelement, p_msg text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_expected then
    raise exception 'FAIL: % (obținut: %, așteptat: %)', p_msg, p_got, p_expected;
  end if;
  raise notice 'ok - %', p_msg;
end $$;

create or replace function tests.throws(p_sql text, p_pattern text, p_msg text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm ~* p_pattern then
      raise notice 'ok - % [%]', p_msg, sqlerrm;
      return;
    end if;
    raise exception 'FAIL: % – eroare neașteptată: %', p_msg, sqlerrm;
  end;
  raise exception 'FAIL: % – nu a generat eroare', p_msg;
end $$;

-- Execută SQL și întoarce numărul de rânduri afectate.
create or replace function tests.affected(p_sql text) returns int language plpgsql as $$
declare n int;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end $$;

grant execute on all functions in schema tests to authenticated, anon;

-- Pornim de la date tranzacționale curate (totul este anulat la final prin ROLLBACK).
select set_config('app.restoring', 'on', true);
delete from public.stock_movements;
delete from public.bar_shift_items; delete from public.bar_shifts;
delete from public.bar_inventory_items; delete from public.bar_inventory_sessions;
delete from public.kitchen_inventory_items; delete from public.kitchen_inventory_sessions;
delete from public.import_history; delete from public.backups;
delete from public.products where code like 'E2E-%' or code = 'T-1' or name_normalized like '%e2e%';
update public.products set purchase_price = null, sale_price = null, min_stock = null;
select set_config('app.restoring', 'off', true);
