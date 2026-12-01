-- =====================================================================
-- Migrare 006: vederi de raportare, panou principal, sincronizare în timp real
-- =====================================================================

-- Linii de vânzare bar din sursele finalizate (ture închise + inventare generale finalizate).
create or replace view public.v_bar_sales_lines
with (security_invoker = true) as
select
  'bar_ture'::text         as source,
  s.id                     as ref_id,
  s.end_date               as sale_date,
  s.start_date,
  s.end_date,
  s.barman_id,
  s.barman_name,
  i.product_id,
  i.product_name,
  i.category_name,
  i.unit,
  i.stoc_initial,
  i.intrari,
  i.protocol,
  i.iesiri_fara_vanzare,
  i.stoc_final,
  i.cantitate_vanduta,
  i.valoare_vanduta,
  i.valoare_protocol,
  i.valoare_stoc_final     as valoare_stoc,
  i.sale_price,
  i.portion_qty,
  i.purchase_price,
  i.package_qty
from public.bar_shifts s
join public.bar_shift_items i on i.shift_id = s.id
where s.status = 'inchisa'
union all
select
  'bar_general'::text,
  b.id,
  b.inventory_date,
  b.inventory_date,
  b.inventory_date,
  null::uuid,
  null::text,
  i.product_id,
  i.product_name,
  i.category_name,
  i.unit,
  i.stoc_initial,
  i.intrari,
  i.protocol,
  0::numeric,
  i.stoc_final,
  i.iesiri,
  i.valoare_vanduta,
  i.valoare_protocol,
  i.valoare_stoc,
  i.sale_price,
  i.portion_qty,
  i.purchase_price,
  i.package_qty
from public.bar_inventory_sessions b
join public.bar_inventory_items i on i.session_id = b.id
where b.status = 'finalizat';

grant select on public.v_bar_sales_lines to authenticated;
revoke all on public.v_bar_sales_lines from anon;

-- ---------------------------------------------------------------------
-- Panou principal – indicatori (sursa autoritară este declarată explicit)
-- ---------------------------------------------------------------------
create or replace function public.dashboard_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_stock_src text := app.setting_text('bar_stock_source', 'bar_ture');
  v_sales_src text := app.setting_text('bar_sales_source', 'bar_ture');
  v_month_start date := date_trunc('month', app.today_ro())::date;
  v_month_end date := (date_trunc('month', app.today_ro()) + interval '1 month - 1 day')::date;
  v_bar_value numeric; v_bar_ref jsonb;
  v_kit_value numeric; v_kit_ref jsonb;
  v_sales numeric; v_protocol numeric;
  v_low jsonb; v_neg jsonb; v_active jsonb; v_last_kitchen jsonb;
  v_last_shift public.bar_shifts;
  v_last_bar public.bar_inventory_sessions;
  v_last_kit public.kitchen_inventory_sessions;
begin
  perform app.require_role('administrator', 'manager');

  select * into v_last_shift from public.bar_shifts where status = 'inchisa' order by end_date desc, closed_at desc limit 1;
  select * into v_last_bar from public.bar_inventory_sessions where status = 'finalizat' order by inventory_date desc limit 1;
  select * into v_last_kit from public.kitchen_inventory_sessions where status = 'finalizat' order by inventory_date desc limit 1;

  -- Valoare stoc bar: O SINGURĂ sursă (fără dublă numărare a aceluiași stoc fizic).
  if v_stock_src = 'bar_ture' and v_last_shift.id is not null then
    select coalesce(sum(valoare_stoc_final), 0) into v_bar_value from public.bar_shift_items where shift_id = v_last_shift.id;
    v_bar_ref := jsonb_build_object('source', 'bar_ture', 'label', 'Ultima tură închisă',
                                    'date', v_last_shift.end_date, 'id', v_last_shift.id, 'barman', v_last_shift.barman_name);
  elsif v_last_bar.id is not null then
    select coalesce(sum(valoare_stoc), 0) into v_bar_value from public.bar_inventory_items where session_id = v_last_bar.id;
    v_bar_ref := jsonb_build_object('source', 'bar_general', 'label', 'Ultimul inventar general bar finalizat',
                                    'date', v_last_bar.inventory_date, 'id', v_last_bar.id);
  elsif v_last_shift.id is not null then
    select coalesce(sum(valoare_stoc_final), 0) into v_bar_value from public.bar_shift_items where shift_id = v_last_shift.id;
    v_bar_ref := jsonb_build_object('source', 'bar_ture', 'label', 'Ultima tură închisă (fără inventar general)',
                                    'date', v_last_shift.end_date, 'id', v_last_shift.id);
  end if;

  if v_last_kit.id is not null then
    select coalesce(sum(valoare_stoc), 0) into v_kit_value from public.kitchen_inventory_items where session_id = v_last_kit.id;
    v_kit_ref := jsonb_build_object('source', 'bucatarie', 'label', 'Ultimul inventar de bucătărie finalizat',
                                    'date', v_last_kit.inventory_date, 'id', v_last_kit.id);
  end if;

  select coalesce(sum(valoare_vanduta), 0), coalesce(sum(valoare_protocol), 0)
    into v_sales, v_protocol
  from public.v_bar_sales_lines
  where source = v_sales_src and sale_date between v_month_start and v_month_end;

  -- Produse sub stoc minim (bar: sursa autoritară; bucătărie: ultimul inventar finalizat)
  with bar_stock as (
    select i.product_id, i.product_name, i.unit, i.stoc_final as qty, 'bar'::text as dept
    from public.bar_shift_items i
    where (v_bar_ref ->> 'source') = 'bar_ture' and i.shift_id = (v_bar_ref ->> 'id')::uuid
    union all
    select i.product_id, i.product_name, i.unit, i.stoc_final, 'bar'
    from public.bar_inventory_items i
    where (v_bar_ref ->> 'source') = 'bar_general' and i.session_id = (v_bar_ref ->> 'id')::uuid
    union all
    select i.product_id, i.product_name, i.unit, i.stoc_faptic, 'bucatarie'
    from public.kitchen_inventory_items i where i.session_id = v_last_kit.id
  ), low as (
    select b.*, p.min_stock from bar_stock b join public.products p on p.id = b.product_id
    where p.min_stock is not null and b.qty is not null and b.qty < p.min_stock and p.archived_at is null
  )
  select jsonb_build_object('count', count(*),
           'items', coalesce(jsonb_agg(jsonb_build_object('product_id', product_id, 'product_name', product_name,
                     'unit', unit, 'qty', qty, 'min_stock', min_stock, 'dept', dept) order by product_name)
                     filter (where true), '[]'::jsonb))
    into v_low from low;

  -- Stocuri negative / diferențe negative
  with neg as (
    select i.product_name, i.stoc_final as qty, 'Stoc general bar'::text as sursa, v_last_bar.inventory_date as data
    from public.bar_inventory_items i
    where i.session_id in (select id from public.bar_inventory_sessions where status <> 'finalizat'
                           union select v_last_bar.id)
      and i.stoc_final < 0
    union all
    select i.product_name, i.cantitate_vanduta, 'Tură bar (vânzare negativă)', s.end_date
    from public.bar_shift_items i join public.bar_shifts s on s.id = i.shift_id
    where s.id = v_last_shift.id and i.cantitate_vanduta < 0
  )
  select jsonb_build_object('count', count(*),
           'items', coalesce(jsonb_agg(jsonb_build_object('product_name', product_name, 'qty', qty, 'source', sursa, 'date', data)), '[]'::jsonb))
    into v_neg from neg;

  select jsonb_build_object('id', s.id, 'barman_name', s.barman_name, 'start_date', s.start_date, 'end_date', s.end_date,
                            'status', s.status, 'opened_at', s.opened_at,
                            'completed', (select count(*) from public.bar_shift_items where shift_id = s.id and stoc_final is not null),
                            'total', (select count(*) from public.bar_shift_items where shift_id = s.id))
    into v_active
  from public.bar_shifts s where s.status in ('deschisa', 'in_desfasurare') limit 1;

  select jsonb_build_object('id', k.id, 'date', k.inventory_date, 'status', k.status,
                            'value', (select coalesce(sum(valoare_stoc), 0) from public.kitchen_inventory_items where session_id = k.id))
    into v_last_kitchen
  from public.kitchen_inventory_sessions k order by k.inventory_date desc limit 1;

  return jsonb_build_object(
    'bar_stock_value', v_bar_value,
    'bar_stock_ref', v_bar_ref,
    'kitchen_stock_value', v_kit_value,
    'kitchen_stock_ref', v_kit_ref,
    'restaurant_stock_value', coalesce(v_bar_value, 0) + coalesce(v_kit_value, 0),
    'bar_sales_month', v_sales,
    'protocol_month', v_protocol,
    'sales_source', v_sales_src,
    'month_start', v_month_start,
    'month_end', v_month_end,
    'low_stock', v_low,
    'negative_stock', v_neg,
    'active_shift', v_active,
    'last_kitchen', v_last_kitchen,
    'pending_reconciliation', (select count(*) from public.bar_shifts where needs_reconciliation)
                              + (select count(*) from public.bar_inventory_sessions where needs_reconciliation)
  );
end;
$$;

create or replace function public.dashboard_charts(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_stock_src text := app.setting_text('bar_stock_source', 'bar_ture');
  v_sales_src text := app.setting_text('bar_sales_source', 'bar_ture');
  v_today date := app.today_ro();
  v_month_start date := date_trunc('month', app.today_ro())::date;
  v_year_ago date := (date_trunc('month', app.today_ro()) - interval '11 months')::date;
  v_daily jsonb; v_cat jsonb; v_top jsonb; v_stock jsonb; v_prot jsonb; v_kit jsonb;
begin
  perform app.require_role('administrator', 'manager');

  select coalesce(jsonb_agg(jsonb_build_object('date', d, 'value', v) order by d), '[]'::jsonb) into v_daily
  from (select sale_date as d, sum(coalesce(valoare_vanduta, 0)) as v
        from public.v_bar_sales_lines
        where source = v_sales_src and sale_date > v_today - p_days and sale_date <= v_today
        group by sale_date) x;

  select coalesce(jsonb_agg(jsonb_build_object('category', c, 'value', v) order by v desc), '[]'::jsonb) into v_cat
  from (select coalesce(category_name, 'Fără categorie') as c, sum(coalesce(valoare_vanduta, 0)) as v
        from public.v_bar_sales_lines
        where source = v_sales_src and sale_date >= v_month_start and sale_date <= v_today
        group by 1) x;

  select coalesce(jsonb_agg(jsonb_build_object('product', p, 'unit', u, 'qty', q, 'value', v) order by v desc), '[]'::jsonb) into v_top
  from (select product_name as p, unit as u, sum(coalesce(cantitate_vanduta, 0)) as q, sum(coalesce(valoare_vanduta, 0)) as v
        from public.v_bar_sales_lines
        where source = v_sales_src and sale_date >= v_month_start and sale_date <= v_today
        group by product_name, unit
        order by v desc limit 10) x;

  select coalesce(jsonb_agg(jsonb_build_object('date', d, 'bar', b, 'bucatarie', k) order by d), '[]'::jsonb) into v_stock
  from (
    select d, sum(b) filter (where b is not null) as b, sum(k) filter (where k is not null) as k from (
      select s.end_date as d, sum(i.valoare_stoc_final) as b, null::numeric as k
      from public.bar_shifts s join public.bar_shift_items i on i.shift_id = s.id
      where v_stock_src = 'bar_ture' and s.status = 'inchisa' and s.end_date >= v_year_ago
      group by s.end_date
      union all
      select b.inventory_date, sum(i.valoare_stoc), null
      from public.bar_inventory_sessions b join public.bar_inventory_items i on i.session_id = b.id
      where v_stock_src = 'bar_general' and b.status = 'finalizat' and b.inventory_date >= v_year_ago
      group by b.inventory_date
      union all
      select k.inventory_date, null, sum(i.valoare_stoc)
      from public.kitchen_inventory_sessions k join public.kitchen_inventory_items i on i.session_id = k.id
      where k.status = 'finalizat' and k.inventory_date >= v_year_ago
      group by k.inventory_date
    ) u group by d
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object('month', m, 'value', v, 'qty_lines', n) order by m), '[]'::jsonb) into v_prot
  from (select to_char(date_trunc('month', sale_date), 'YYYY-MM') as m, sum(coalesce(valoare_protocol, 0)) as v,
               count(*) filter (where protocol > 0) as n
        from public.v_bar_sales_lines
        where source = v_sales_src and sale_date >= v_year_ago
        group by 1) x;

  select coalesce(jsonb_agg(jsonb_build_object('date', d, 'value', v) order by d), '[]'::jsonb) into v_kit
  from (select k.inventory_date as d, sum(coalesce(i.valoare_stoc, 0)) as v
        from public.kitchen_inventory_sessions k join public.kitchen_inventory_items i on i.session_id = k.id
        where k.status = 'finalizat'
        group by k.inventory_date order by k.inventory_date desc limit 12) x;

  return jsonb_build_object('sales_daily', v_daily, 'sales_by_category', v_cat, 'top_products', v_top,
                            'stock_evolution', v_stock, 'protocol_monthly', v_prot, 'kitchen_monthly', v_kit,
                            'sales_source', v_sales_src, 'stock_source', v_stock_src);
end;
$$;

-- Comparație între două inventare de bucătărie (pe produs).
create or replace function public.kitchen_comparison(p_current uuid, p_previous uuid)
returns table (
  product_id uuid, product_name text, category_name text, unit public.unit_measure,
  qty_current numeric, qty_previous numeric, value_current numeric, value_previous numeric,
  value_diff numeric, pct_change numeric
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform app.require_role('administrator', 'manager');
  return query
  select coalesce(c.product_id, p.product_id), coalesce(c.product_name, p.product_name),
         coalesce(c.category_name, p.category_name), coalesce(c.unit, p.unit),
         c.stoc_faptic, p.stoc_faptic, c.valoare_stoc, p.valoare_stoc,
         coalesce(c.valoare_stoc, 0) - coalesce(p.valoare_stoc, 0),
         case when coalesce(p.valoare_stoc, 0) = 0 then null
              else round((coalesce(c.valoare_stoc, 0) - p.valoare_stoc) / p.valoare_stoc * 100, 2) end
  from (select * from public.kitchen_inventory_items where session_id = p_current) c
  full join (select * from public.kitchen_inventory_items where session_id = p_previous) p
    on p.product_id = c.product_id
  order by 3, 2;
end;
$$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

-- ---------------------------------------------------------------------
-- Realtime: modificările se propagă către toate dispozitivele conectate (RLS se aplică).
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array[
    'categories', 'products', 'suppliers', 'bar_inventory_sessions', 'bar_inventory_items',
    'bar_shifts', 'bar_shift_items', 'kitchen_inventory_sessions', 'kitchen_inventory_items',
    'app_settings', 'user_roles', 'profiles'
  ] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                   and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
