-- Calcule stoc general bar, porții ML, protocol, bucătărie (conversie G/KG)
update public.products set purchase_price = 70, sale_price = 20 where name = 'Vodka 0,7 L';
update public.products set purchase_price = 5, sale_price = 15 where name = 'Bere blondă 0,5 L';
update public.products set purchase_price = 40 where name = 'Boia';
update public.products set purchase_price = 3.5 where name = 'Cartofi';

set local role authenticated;
select tests.as_user('admin@nordbistro.local');

select tests.ok(public.create_bar_session('2026-11-01') is not null, 'admin creează inventar general bar');

update public.bar_inventory_items set stoc_initial = 1400, intrari = 700, iesiri = 500, protocol = 100
 where product_name = 'Vodka 0,7 L' and session_id = (select id from public.bar_inventory_sessions where inventory_date = '2026-11-01');
update public.bar_inventory_items set stoc_initial = 24, intrari = 48, iesiri = 30, protocol = 2
 where product_name = 'Bere blondă 0,5 L' and session_id = (select id from public.bar_inventory_sessions where inventory_date = '2026-11-01');

select tests.eq((select stoc_final from public.bar_inventory_items where product_name = 'Vodka 0,7 L'), 1500.000::numeric(14,3),
  'Stoc final = 1400 + 700 − 500 − 100 = 1500 ML');
select tests.eq((select valoare_vanduta from public.bar_inventory_items where product_name = 'Vodka 0,7 L'), 200.00::numeric(14,2),
  'Valoare vândută ML = (500 / 50) × 20 = 200 lei (protocolul exclus)');
select tests.eq((select valoare_stoc from public.bar_inventory_items where product_name = 'Vodka 0,7 L'), 150.00::numeric(14,2),
  'Valoare stoc = 1500 ML × (70 / 700) = 150 lei (cost de achiziție)');
select tests.eq((select valoare_protocol from public.bar_inventory_items where product_name = 'Vodka 0,7 L'), 10.00::numeric(14,2),
  'Valoare protocol la cost = 100 × 0,1 = 10 lei');
select tests.eq((select stoc_final from public.bar_inventory_items where product_name = 'Bere blondă 0,5 L'), 40.000::numeric(14,3),
  'Bere: 24 + 48 − 30 − 2 = 40 buc');
select tests.eq((select valoare_vanduta from public.bar_inventory_items where product_name = 'Bere blondă 0,5 L'), 450.00::numeric(14,2),
  'Bere: valoare vândută = 30 × 15 = 450 lei');

-- Zecimale și stoc negativ (nu este transformat în zero)
update public.bar_inventory_items set stoc_initial = 10.5, intrari = 0, iesiri = 12.25, protocol = 0
 where product_name = 'Gin London Dry 0,7 L';
select tests.eq((select stoc_final from public.bar_inventory_items where product_name = 'Gin London Dry 0,7 L'), -1.750::numeric(14,3),
  'Stoc negativ păstrat (−1,75), nu este rotunjit la zero');

select tests.throws($$update public.bar_inventory_items set intrari = -5 where product_name = 'Gin London Dry 0,7 L'$$,
  'check constraint', 'Cantitățile negative introduse sunt respinse de baza de date');

-- Bucătărie: stoc în grame, preț per kg
select tests.ok(public.create_kitchen_session('2026-11-01') is not null, 'admin creează inventar bucătărie');
select tests.eq((select stoc_faptic from public.kitchen_inventory_items where product_name = 'Boia'), null::numeric(14,3),
  'Cantitățile bucătăriei rămân necompletate (NULL) până la numărare');
update public.kitchen_inventory_items set stoc_faptic = 250 where product_name = 'Boia';
select tests.eq((select valoare_stoc from public.kitchen_inventory_items where product_name = 'Boia'), 10.00::numeric(14,2),
  'Boia: 250 G × (40 lei/KG ÷ 1000) = 10 lei');
update public.kitchen_inventory_items set stoc_faptic = 0 where product_name = 'Cartofi';
select tests.eq((select valoare_stoc from public.kitchen_inventory_items where product_name = 'Cartofi'), 0.00::numeric(14,2),
  'Stoc zero introdus explicit = 0 lei (diferit de necompletat)');

select tests.throws($$select public.finalize_kitchen_session((select id from public.kitchen_inventory_sessions where inventory_date = '2026-11-01'))$$,
  'nu au cantitatea completat', 'Finalizarea bucătăriei este refuzată cât timp lipsesc cantități');
update public.kitchen_inventory_items set stoc_faptic = 1 where stoc_faptic is null;
select tests.eq((public.finalize_kitchen_session((select id from public.kitchen_inventory_sessions where inventory_date = '2026-11-01')) ->> 'status'),
  'finalizat', 'Inventarul de bucătărie se finalizează când toate cantitățile sunt completate');
select tests.eq(tests.affected($$update public.kitchen_inventory_items set stoc_faptic = 5 where product_name = 'Boia'$$), 0,
  'Inventarul de bucătărie finalizat este blocat (RLS: 0 rânduri modificate)');
select tests.eq((select stoc_faptic from public.kitchen_inventory_items where product_name = 'Boia'), 250.000::numeric(14,3),
  'Valoarea din inventarul finalizat a rămas neschimbată');
