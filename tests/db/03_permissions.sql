-- Permisiuni pe roluri (aplicate la nivel de bază de date – RLS + RPC)
set local role authenticated;

-- Barman
select tests.as_user('barman@nordbistro.local');
select tests.eq((select count(*)::int from public.kitchen_inventory_sessions), 0, 'barman: nu vede inventarul bucătăriei');
select tests.throws($$select public.create_kitchen_session('2026-12-01')$$, 'permisiunea', 'barman: nu poate crea inventar bucătărie');
select tests.eq((select count(*)::int from public.audit_logs), 0, 'barman: nu are acces la jurnalul de audit');
select tests.eq((select count(*)::int from public.bar_inventory_sessions), 0, 'barman: nu vede stocul general bar');
select tests.eq(tests.affected($$update public.products set sale_price = 1$$), 0, 'barman: nu poate modifica prețurile produselor');
select tests.throws($$delete from public.products$$, 'permission denied', 'barman: nu poate șterge produse');
select tests.throws($$select public.reopen_shift(gen_random_uuid(), 'motiv test')$$, 'permisiunea', 'barman: nu poate redeschide ture');
select tests.throws($$select public.dashboard_summary()$$, 'permisiunea', 'barman: nu vede rapoartele financiare');
select tests.throws($$select public.create_backup()$$, 'permisiunea', 'barman: nu poate crea backup');
select tests.ok((select count(*) from public.products) > 0, 'barman: vede nomenclatorul (denumiri)');

-- Personal bucătărie
select tests.as_user('bucatar@nordbistro.local');
select tests.throws($$select public.create_kitchen_session('2026-07-15')$$, 'prima zi', 'bucătărie: nu poate alege date alternative');
select tests.ok(public.create_kitchen_session(date_trunc('month', app.today_ro())::date) is not null, 'bucătărie: creează inventarul lunii curente');
update public.kitchen_inventory_items set stoc_faptic = 2 where product_name = 'Cartofi';
select tests.eq((select stoc_faptic from public.kitchen_inventory_items where product_name = 'Cartofi'), 2.000::numeric(14,3), 'bucătărie: salvează cantități în ciornă');
select tests.throws($$update public.kitchen_inventory_items set purchase_price = 1 where product_name = 'Cartofi'$$, 'prețurile', 'bucătărie: nu poate modifica prețurile');
select tests.throws($$select public.start_shift('2026-12-01', '2026-12-02')$$, 'permisiunea', 'bucătărie: nu are acces la bar');
select tests.eq((select count(*)::int from public.bar_shift_items), 0, 'bucătărie: nu vede turele de bar');
select tests.throws($$select public.dashboard_summary()$$, 'permisiunea', 'bucătărie: nu vede rapoartele financiare');
select tests.throws($$select public.reopen_kitchen_session(gen_random_uuid(), 'x motiv')$$, 'permisiunea', 'bucătărie: nu poate redeschide inventare');

-- Manager
select tests.as_user('manager@nordbistro.local');
select tests.ok((public.dashboard_summary()) ? 'bar_stock_value', 'manager: vede panoul financiar');
select tests.ok((select count(*) from public.kitchen_inventory_sessions) >= 1, 'manager: vede inventarele bucătăriei');
select tests.eq(tests.affected($$update public.kitchen_inventory_items set stoc_faptic = 99$$), 0, 'manager: nu poate modifica inventare');
select tests.eq(tests.affected($$update public.user_roles set role = 'administrator'$$), 0, 'manager: nu poate gestiona utilizatori');
select tests.throws($$select public.restore_backup('{}'::jsonb, 'RESTAURARE')$$, 'permisiunea', 'manager: nu poate restaura backup');
select tests.eq((select count(*)::int from public.audit_logs), 0, 'manager: nu are acces la jurnalul de audit');
select tests.throws($$delete from public.audit_logs$$, 'permission denied', 'manager: nu poate șterge istoricul');

-- Administrator
select tests.as_user('admin@nordbistro.local');
select tests.ok((select count(*) from public.audit_logs) > 0, 'administrator: vede jurnalul de audit');
select tests.throws($$delete from public.audit_logs$$, 'permission denied|nu poate fi modificat', 'administrator: nici el nu poate șterge auditul');
select tests.throws($$update public.user_roles set role = 'manager' where role = 'administrator'$$, 'ultimul administrator',
  'nu se poate elimina ultimul administrator');

-- Neautentificat
reset role;
set local role anon;
select set_config('request.jwt.claims', '', true);
select tests.throws($$select count(*) from public.products$$, 'permission denied', 'anonim: fără acces la date');
select tests.throws($$select public.start_shift('2026-12-01', '2026-12-02')$$, 'permission denied', 'anonim: fără acces la funcții');
reset role;
select tests.throws($$update public.audit_logs set action = 'x'$$, 'nu poate fi modificat', 'auditul este imuabil chiar și pentru proprietarul bazei');

-- Personalul de bucătărie nu poate muta data inventarului (doar administratorul).
set local role authenticated;
select tests.as_user('bucatar@nordbistro.local');
select tests.throws($$update public.kitchen_inventory_sessions set inventory_date = '2026-07-15'$$, 'Doar administratorul', 'bucătărie: nu poate schimba data inventarului');
