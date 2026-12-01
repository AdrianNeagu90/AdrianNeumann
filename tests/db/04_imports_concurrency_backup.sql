-- Import Excel (validare tranzacțională), versiuni concurente, backup/restaurare
set local role authenticated;
select tests.as_user('admin@nordbistro.local');

select tests.throws($$select public.import_products('[{"name":"Tonic premium","category":"Sucuri și băuturi răcoritoare","department":"Bar","unit":"litri ml"}]'::jsonb)$$,
  'unitate de măsură invalidă', 'import: unitatea de măsură invalidă este semnalată');
select tests.throws($$select public.import_products('[{"name":"Tonic premium","category":"Sucuri","department":"Bar","unit":"BUC"},{"name":"tonic  PREMIUM","category":"Sucuri","department":"Bar","unit":"BUC"}]'::jsonb)$$,
  'mai multe ori', 'import: duplicatele din fișier sunt detectate (denumire normalizată)');
select tests.throws($$select public.import_products('[{"name":"Tonic premium","category":"Sucuri","department":"Bar","unit":"BUC","purchase_price":"-3"}]'::jsonb)$$,
  'negative', 'import: prețurile negative sunt respinse');
select tests.eq((select count(*)::int from public.products where name = 'Tonic premium'), 0, 'import eșuat: nimic nu a fost salvat (tranzacție)');

select tests.eq((public.import_products(
  '[{"code":"T-1","name":"tonic premium","category":"Sucuri și băuturi răcoritoare","department":"Bar","unit":"buc","purchase_price":"3,50","sale_price":"12"},
    {"name":"Vodka 0,7 L","category":"Vodka","department":"Bar","unit":"ML","purchase_price":"1"}]'::jsonb,
  'produse.xlsx', 'hash-1', 'skip') ->> 'inserted')::int, 1, 'import: un produs nou adăugat, virgula zecimală acceptată');
select tests.eq((select name from public.products where code = 'T-1'), 'Tonic premium', 'import: denumirea primește majusculă inițială');
select tests.eq((select purchase_price from public.products where code = 'T-1'), 3.5000::numeric(14,4), 'import: 3,50 → 3.5');
select tests.ok((select purchase_price from public.products where name = 'Vodka 0,7 L') is distinct from 1,
  'import: produsul existent NU este suprascris în tăcere');
select tests.throws($$select public.import_products('[{"name":"Alt produs","category":"Diverse","department":"Bar","unit":"BUC"}]'::jsonb, 'produse.xlsx', 'hash-1')$$,
  'deja importat', 'import: reimportul aceluiași fișier necesită confirmare');
select tests.eq((public.import_products('[{"name":"Produs X","category":"Diverse","department":"Bucătărie","unit":"BUC","code":"T-1"}]'::jsonb, 'p.xlsx', 'hash-2', 'skip') ->> 'skipped')::int, 1,
  'import: codul existent este detectat ca duplicat și ignorat');

-- Import cantități
select public.create_bar_session('2026-11-20');
select tests.eq((public.import_inventory_quantities('bar_general', (select id from public.bar_inventory_sessions where inventory_date = '2026-11-20'),
  '[{"code":"T-1","intrari":"12"},{"name":"VODKA 0,7 l","stoc_initial":"700","intrari":"0"}]'::jsonb, 'set', 'intrari.xlsx', 'hash-3') ->> 'updated')::int, 2,
  'import cantități: două linii actualizate');
select tests.eq((select stoc_initial from public.bar_inventory_items where product_name = 'Vodka 0,7 L'), 700.000::numeric(14,3), 'import: stoc inițial setat');
select tests.throws($$select public.import_inventory_quantities('bar_general', (select id from public.bar_inventory_sessions where inventory_date = '2026-11-20'),
  '[{"name":"Produs inexistent","intrari":"1"}]'::jsonb)$$, 'nu există în nomenclator', 'import: produsele necunoscute sunt semnalate');

-- Versiuni concurente (conflict detectat)
select tests.eq(tests.affected($$update public.bar_inventory_items set intrari = 5 where product_name = 'Vodka 0,7 L' and version = 1$$), 0,
  'concurență: actualizarea cu versiune veche nu modifică nimic');
select tests.eq(tests.affected(format($$update public.bar_inventory_items set intrari = 5 where product_name = 'Vodka 0,7 L' and version = %s$$,
  (select version from public.bar_inventory_items where product_name = 'Vodka 0,7 L'))), 1, 'concurență: actualizarea cu versiunea curentă reușește');

-- Finalizare + date persistente
select tests.eq((public.finalize_bar_session((select id from public.bar_inventory_sessions where inventory_date = '2026-11-20')) ->> 'status'),
  'finalizat', 'inventar general finalizat');
select tests.eq((public.finalize_bar_session((select id from public.bar_inventory_sessions where inventory_date = '2026-11-20')) ->> 'already_finalized'),
  'true', 'finalizarea dublă este ignorată în siguranță');
select public.create_bar_session('2026-11-21');
select tests.eq((select i.stoc_initial from public.bar_inventory_items i join public.bar_inventory_sessions s on s.id = i.session_id
                 where s.inventory_date = '2026-11-21' and i.product_name = 'Vodka 0,7 L'), 705.000::numeric(14,3),
  'report: stocul final (700 + 5) devine stoc inițial în perioada următoare');

-- Backup și restaurare
select tests.ok((public.create_backup() ->> 'format') = 'nord-bistro-backup', 'backup: export JSON complet');
create temp table bk as select public.create_backup() as data;
select tests.ok((public.validate_backup((select data from bk)) ->> 'valid')::boolean, 'backup: structura validă');
select tests.ok(not (public.validate_backup('{"format":"altceva"}'::jsonb) ->> 'valid')::boolean, 'backup: fișierele incompatibile sunt respinse');
select tests.throws($$select public.restore_backup((select data from bk), 'da')$$, 'RESTAURARE', 'restaurarea necesită confirmare explicită');

update public.products set name = 'Produs modificat după backup' where code = 'T-1';
select tests.ok((public.restore_backup((select data from bk), 'RESTAURARE')) ? 'pre_restore_backup_id', 'restaurare efectuată');
select tests.eq((select name from public.products where code = 'T-1'), 'Tonic premium', 'restaurare: datele revin la starea din backup');
select tests.eq((select stoc_initial from public.bar_inventory_items i join public.bar_inventory_sessions s on s.id = i.session_id
                 where s.inventory_date = '2026-11-21' and i.product_name = 'Vodka 0,7 L'), 705.000::numeric(14,3),
  'restaurare: inventarele și coloanele calculate sunt refăcute');
select tests.ok((select count(*) from public.backups where kind = 'pre_restaurare') = 1, 'restaurare: copie automată creată înainte');
select tests.ok(exists (select 1 from public.audit_logs where action = 'restaurare'), 'restaurare: înregistrată în audit');
select tests.ok(exists (select 1 from public.audit_logs where action = 'import_produse'), 'import: înregistrat în audit');
