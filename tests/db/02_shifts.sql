-- Ture bar: calcul vânzări, protocol o singură dată, blocare, report, redeschidere, reconciliere
update public.products set purchase_price = 70, sale_price = 20 where name = 'Vodka 0,7 L';
update public.products set purchase_price = 5, sale_price = 15 where name = 'Bere blondă 0,5 L';

set local role authenticated;
select tests.as_user('barman@nordbistro.local');

select tests.ok(public.start_shift('2026-11-10', '2026-11-11', 'Tura de test', null, '11111111-1111-1111-1111-111111111111') is not null,
  'barmanul deschide o tură de 2 zile');
select tests.eq(public.start_shift('2026-11-10', '2026-11-11', 'Tura de test', null, '11111111-1111-1111-1111-111111111111'),
  (select id from public.bar_shifts where client_request_id = '11111111-1111-1111-1111-111111111111'),
  'trimiterea duplicată (același client_request_id) nu creează altă tură');
select tests.eq((select count(*)::int from public.bar_shifts), 1, 'există o singură tură');
select tests.throws($$select public.start_shift('2026-11-12', '2026-11-13')$$, 'tură activă', 'nu se pot deschide două ture active');

-- Exemplul din specificație
select public.correct_shift_opening((select id from public.bar_shift_items where product_name = 'Vodka 0,7 L'), 1000, 'Stoc inițial la prima tură');
update public.bar_shift_items set intrari = 700, stoc_final = 800, protocol = 100, iesiri_fara_vanzare = 0 where product_name = 'Vodka 0,7 L';
select tests.eq((select cantitate_vanduta from public.bar_shift_items where product_name = 'Vodka 0,7 L'), 800.000::numeric(14,3),
  'Cantitate vândută = 1000 + 700 − 800 − 100 − 0 = 800 ML (protocol scăzut o singură dată)');
select tests.eq((select valoare_vanduta from public.bar_shift_items where product_name = 'Vodka 0,7 L'), 320.00::numeric(14,2),
  'Valoare vândută = (800 / 50) × 20 = 320 lei');
select tests.eq((select status::text from public.bar_shifts limit 1), 'in_desfasurare', 'prima modificare trece tura în „În desfășurare”');

select tests.throws($$update public.bar_shift_items set stoc_initial = 5 where product_name = 'Vodka 0,7 L'$$,
  'necesită un motiv', 'stocul de început nu poate fi modificat fără motiv');
select tests.throws($$select public.correct_shift_opening((select id from public.bar_shift_items where product_name = 'Vodka 0,7 L'), 5, '')$$,
  'Motivul', 'corecția fără motiv este respinsă');
select tests.throws($$update public.bar_shift_items set sale_price = 1 where product_name = 'Vodka 0,7 L'$$,
  'prețurile', 'barmanul nu poate modifica prețurile');

-- Bere: unități
update public.bar_shift_items set intrari = 24, stoc_final = 20, protocol = 1 where product_name = 'Bere blondă 0,5 L';
select tests.eq((select valoare_vanduta from public.bar_shift_items where product_name = 'Bere blondă 0,5 L'), 45.00::numeric(14,2),
  'Bere: (0 + 24 − 20 − 1) × 15 = 45 lei');

select tests.throws($$select public.close_shift((select id from public.bar_shifts limit 1))$$,
  'nu au stocul final', 'închiderea este refuzată cât timp lipsesc stocuri finale');

update public.bar_shift_items set stoc_final = stoc_initial where stoc_final is null;

-- Prețul se schimbă înainte de închidere → se salvează prețul valabil la închidere
reset role;
update public.products set sale_price = 25 where name = 'Bere blondă 0,5 L';
set local role authenticated;
select tests.as_user('barman@nordbistro.local');

select tests.eq((public.close_shift((select id from public.bar_shifts limit 1)) ->> 'status'), 'inchisa', 'barmanul închide tura');
select tests.eq((select count(*)::int from public.bar_shifts), 0, 'barmanul nu mai vede tura închisă (doar tura curentă)');
select tests.eq(tests.affected($$update public.bar_shift_items set stoc_final = 1$$), 0, 'barmanul nu poate modifica tura închisă');

-- Mișcări de stoc înregistrate o singură dată
reset role;
select tests.eq((select valoare_vanduta from public.bar_shift_items where product_name = 'Bere blondă 0,5 L'), 75.00::numeric(14,2),
  'la închidere se salvează prețul curent (3 × 25 = 75 lei)');
select tests.eq((select count(*)::int from public.stock_movements where source_table = 'bar_shifts' and movement_type = 'protocol'
                 and product_id = (select id from public.products where name = 'Vodka 0,7 L')), 1,
  'protocolul este înregistrat o singură dată în registrul de mișcări');

-- Prețul se schimbă după închidere → istoricul rămâne neschimbat
update public.products set sale_price = 99 where name = 'Bere blondă 0,5 L';
select tests.eq((select sale_price from public.bar_shift_items where product_name = 'Bere blondă 0,5 L'), 25.0000::numeric(14,4),
  'prețul istoric din tura închisă este păstrat după modificarea nomenclatorului');
select tests.ok((select count(*) from public.price_history where product_id = (select id from public.products where name = 'Bere blondă 0,5 L')) >= 3,
  'modificările de preț sunt înregistrate în istoricul prețurilor');

-- Tura următoare preia stocul final
set local role authenticated;
select tests.as_user('barman@nordbistro.local');
select tests.throws($$select public.start_shift('2026-11-10', '2026-11-12')$$, 'suprapune', 'turele suprapuse sunt respinse');
select public.start_shift('2026-11-11', '2026-11-12');
select tests.eq((select stoc_initial from public.bar_shift_items where product_name = 'Vodka 0,7 L'), 800.000::numeric(14,3),
  'stocul de început al turei noi = stocul final al turei anterioare (800 ML)');

-- Administratorul redeschide tura anterioară și corectează stocul final
select tests.as_user('admin@nordbistro.local');
select tests.throws($$select public.reopen_shift((select id from public.bar_shifts where start_date = '2026-11-10'), '')$$,
  'Motivul', 'redeschiderea fără motiv este refuzată');
select public.reopen_shift((select id from public.bar_shifts where start_date = '2026-11-10'), 'Corecție numărătoare vodka');
select tests.eq((select status::text from public.bar_shifts where start_date = '2026-11-10'), 'redeschisa', 'tura este „Redeschisă de administrator”');
update public.bar_shift_items set stoc_final = 750
 where product_name = 'Vodka 0,7 L' and shift_id = (select id from public.bar_shifts where start_date = '2026-11-10');
select tests.eq((public.close_shift((select id from public.bar_shifts where start_date = '2026-11-10')) ->> 'discrepancies')::int, 1,
  'la re-închidere diferența față de tura următoare este semnalată (nu suprascrisă)');
select tests.eq((select stoc_initial from public.bar_shift_items i join public.bar_shifts s on s.id = i.shift_id
                 where s.start_date = '2026-11-11' and i.product_name = 'Vodka 0,7 L'), 800.000::numeric(14,3),
  'stocul de început al turei următoare NU a fost suprascris în tăcere');
select tests.ok((select needs_reconciliation from public.bar_shifts where start_date = '2026-11-11'), 'tura următoare necesită reconciliere');
select tests.eq((select diferenta from public.shift_discrepancies((select id from public.bar_shifts where start_date = '2026-11-11')) limit 1),
  50.000::numeric, 'diferența afișată este de 50 ML');
select public.reconcile_shift((select id from public.bar_shifts where start_date = '2026-11-11'), 'aplica', 'Preluare stoc corectat');
select tests.eq((select stoc_initial from public.bar_shift_items i join public.bar_shifts s on s.id = i.shift_id
                 where s.start_date = '2026-11-11' and i.product_name = 'Vodka 0,7 L'), 750.000::numeric(14,3),
  'după reconcilierea administratorului stocul de început devine 750 ML');
select tests.ok(not (select needs_reconciliation from public.bar_shifts where start_date = '2026-11-11'), 'reconcilierea este finalizată');

reset role;
select tests.ok(exists (select 1 from public.audit_logs where action = 'redeschidere_tura' and reason = 'Corecție numărătoare vodka'),
  'redeschiderea este în jurnalul de audit cu motivul');
select tests.ok(exists (select 1 from public.audit_logs where action = 'corectie_stoc_inceput' and reason = 'Stoc inițial la prima tură'),
  'corecția stocului de început este în audit cu motivul');
select tests.ok(exists (select 1 from public.audit_logs where action = 'inchidere_tura'), 'închiderea turei este în audit');
