-- Actualizările aplicației nu șterg și nu resetează datele: toate migrările sunt re-rulabile (idempotente).
update public.products set purchase_price = 70, sale_price = 20 where name = 'Vodka 0,7 L';
set local role authenticated;
select tests.as_user('admin@nordbistro.local');
select public.create_bar_session('2026-10-01');
update public.bar_inventory_items set stoc_initial = 123.5 where product_name = 'Vodka 0,7 L';
select public.finalize_bar_session((select id from public.bar_inventory_sessions where inventory_date = '2026-10-01'));
reset role;

create temp table before_counts as
select (select count(*) from public.products) p, (select count(*) from public.categories) c,
       (select count(*) from public.bar_inventory_items) i, (select count(*) from public.audit_logs) a,
       (select count(*) from public.app_settings) s, (select count(*) from public.user_roles) r;

set client_min_messages = warning;
\i supabase/migrations/20261201000100_core_schema.sql
\i supabase/migrations/20261201000200_security_triggers.sql
\i supabase/migrations/20261201000300_rls_policies.sql
\i supabase/migrations/20261201000400_workflows.sql
\i supabase/migrations/20261201000500_imports_backup.sql
\i supabase/migrations/20261201000600_reports_dashboard.sql
\i supabase/migrations/20261201000700_reference_data.sql
\i supabase/migrations/20261201000800_fk_indexes.sql
set client_min_messages = notice;

select tests.ok((select p from before_counts) = (select count(*) from public.products), 're-rularea migrărilor nu duplică/șterge produse');
select tests.ok((select c from before_counts) = (select count(*) from public.categories), 're-rularea migrărilor nu duplică categorii');
select tests.ok((select i from before_counts) = (select count(*) from public.bar_inventory_items), 'liniile de inventar sunt păstrate');
select tests.ok((select a from before_counts) <= (select count(*) from public.audit_logs), 'jurnalul de audit este păstrat');
select tests.ok((select s from before_counts) = (select count(*) from public.app_settings), 'setările existente nu sunt suprascrise');
select tests.ok((select r from before_counts) = (select count(*) from public.user_roles), 'rolurile utilizatorilor sunt păstrate');
select tests.eq((select stoc_initial from public.bar_inventory_items where product_name = 'Vodka 0,7 L'), 123.500::numeric(14,3), 'valorile introduse rămân neschimbate');
select tests.eq((select purchase_price from public.products where name = 'Vodka 0,7 L'), 70.0000::numeric(14,4), 'prețurile rămân neschimbate');
select tests.eq((select status::text from public.bar_inventory_sessions where inventory_date = '2026-10-01'), 'finalizat', 'inventarele finalizate rămân blocate');
