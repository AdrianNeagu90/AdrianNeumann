-- =====================================================================
-- Migrare 008: indecși pentru cheile străine semnalate de Supabase Advisors
-- (non-distructivă, re-rulabilă)
-- =====================================================================
create index if not exists bar_sessions_previous_idx on public.bar_inventory_sessions (previous_session_id);
create index if not exists bar_shifts_previous_idx on public.bar_shifts (previous_shift_id);
create index if not exists kitchen_sessions_previous_idx on public.kitchen_inventory_sessions (previous_session_id);
create index if not exists products_supplier_idx on public.products (supplier_id);
