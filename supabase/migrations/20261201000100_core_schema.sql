-- =====================================================================
-- Nord Bistro – Gestiune Stocuri
-- Migrare 001: schema de bază (tipuri, tabele, constrângeri, indecși)
-- Migrările sunt NON-DISTRUCTIVE: nu șterg și nu rescriu date existente.
-- =====================================================================

create schema if not exists app;
comment on schema app is 'Funcții interne Nord Bistro (neexpuse prin API).';

-- ---------------------------------------------------------------------
-- Tipuri enumerate
-- ---------------------------------------------------------------------
do $$ begin
  create type public.app_role as enum ('administrator', 'barman', 'bucatarie', 'manager');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.department as enum ('bar', 'bucatarie', 'ambele');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.category_scope as enum ('bar', 'bucatarie');
exception when duplicate_object then null; end $$;

-- U.M.: Bucată, Sticlă, ML, Litru, KG, Gram, Porție
do $$ begin
  create type public.unit_measure as enum ('BUC', 'STICLA', 'ML', 'L', 'KG', 'G', 'PORTIE');
exception when duplicate_object then null; end $$;

-- Inventare bar general / bucătărie
do $$ begin
  create type public.session_status as enum ('ciorna', 'finalizat', 'redeschis');
exception when duplicate_object then null; end $$;

-- Ture bar: Deschisă, În desfășurare, Închisă, Redeschisă de administrator
do $$ begin
  create type public.shift_status as enum ('deschisa', 'in_desfasurare', 'inchisa', 'redeschisa');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.movement_type as enum (
    'stoc_initial', 'intrare', 'iesire', 'protocol', 'iesire_fara_vanzare', 'vanzare', 'corectie', 'inventar'
  );
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- Funcții utilitare imuabile
-- ---------------------------------------------------------------------

-- Normalizare denumiri: litere mici, fără diacritice, spații unice.
create or replace function app.normalize_name(p text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(
    regexp_replace(
      translate(
        lower(btrim(coalesce(p, ''))),
        'ăâîșşțţáàäéèëíìïóòöőúùüűçñ',
        'aaisstttaaaeeeiiiooooouuuucn'
      ),
      '\s+', ' ', 'g'
    ),
    ''
  );
$$;

-- Prima literă majusculă (afișare uniformă a produselor).
create or replace function app.initcap_first(p text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when p is null or btrim(p) = '' then p
    else upper(left(btrim(p), 1)) || substr(btrim(p), 2)
  end;
$$;

-- ---------------------------------------------------------------------
-- profiles / user_roles
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null default '',
  email       text,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.user_roles (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null unique references public.profiles (id) on delete cascade,
  role         public.app_role not null,
  assigned_by  uuid,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Nomenclatoare
-- ---------------------------------------------------------------------
create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) > 0),
  scope       public.category_scope not null,
  sort_order  integer not null default 0,
  archived    boolean not null default false,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);
create unique index if not exists categories_scope_name_uq
  on public.categories (scope, app.normalize_name(name));
create index if not exists categories_scope_order_idx on public.categories (scope, sort_order);

create table if not exists public.suppliers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) > 0),
  contact     text,
  phone       text,
  email       text,
  notes       text,
  active      boolean not null default true,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);
create unique index if not exists suppliers_name_uq on public.suppliers (app.normalize_name(name));

create sequence if not exists public.product_code_seq start 1;

create table if not exists public.products (
  id              uuid primary key default gen_random_uuid(),
  code            text not null,
  name            text not null check (length(btrim(name)) > 0),
  name_normalized text generated always as (app.normalize_name(name)) stored,
  category_id     uuid not null references public.categories (id) on delete restrict,
  department      public.department not null,
  unit            public.unit_measure not null,
  purchase_unit   public.unit_measure,
  supplier_id     uuid references public.suppliers (id) on delete set null,
  -- Prețul de achiziție este pentru un ambalaj (package_qty exprimat în U.M. a produsului).
  purchase_price  numeric(14, 4) check (purchase_price is null or purchase_price >= 0),
  package_qty     numeric(14, 4) not null default 1 check (package_qty > 0),
  -- Prețul de vânzare este pentru o porție (portion_qty exprimat în U.M. a produsului).
  sale_price      numeric(14, 4) check (sale_price is null or sale_price >= 0),
  portion_qty     numeric(14, 4) not null default 1 check (portion_qty > 0),
  min_stock       numeric(14, 3) check (min_stock is null or min_stock >= 0),
  active          boolean not null default true,
  archived_at     timestamptz,
  notes           text,
  version         integer not null default 1,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  constraint products_code_not_blank check (length(btrim(code)) > 0)
);
create unique index if not exists products_code_uq on public.products (upper(btrim(code)));
create unique index if not exists products_name_uq on public.products (name_normalized);
create index if not exists products_category_idx on public.products (category_id);
create index if not exists products_department_idx on public.products (department) where archived_at is null;

-- ---------------------------------------------------------------------
-- Locații de stoc (separă soldurile pe module)
-- ---------------------------------------------------------------------
create table if not exists public.stock_locations (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  description text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Inventar Bar – Stoc general (instantanee zilnice)
-- ---------------------------------------------------------------------
create table if not exists public.bar_inventory_sessions (
  id                    uuid primary key default gen_random_uuid(),
  inventory_date        date not null unique,
  status                public.session_status not null default 'ciorna',
  notes                 text,
  previous_session_id   uuid references public.bar_inventory_sessions (id) on delete set null,
  needs_reconciliation  boolean not null default false,
  created_by            uuid,
  finalized_at          timestamptz,
  finalized_by          uuid,
  reopened_at           timestamptz,
  reopened_by           uuid,
  reopen_reason         text,
  version               integer not null default 1,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  updated_by            uuid
);
create index if not exists bar_sessions_status_idx on public.bar_inventory_sessions (status, inventory_date desc);

create table if not exists public.bar_inventory_items (
  id              uuid primary key default gen_random_uuid(),
  session_id      uuid not null references public.bar_inventory_sessions (id) on delete cascade,
  product_id      uuid not null references public.products (id) on delete restrict,
  product_name    text not null,
  category_name   text,
  unit            public.unit_measure not null,
  stoc_initial    numeric(14, 3) not null default 0 check (stoc_initial >= 0),
  intrari         numeric(14, 3) not null default 0 check (intrari >= 0),
  iesiri          numeric(14, 3) not null default 0 check (iesiri >= 0),
  protocol        numeric(14, 3) not null default 0 check (protocol >= 0),
  -- Stoc final = Stoc inițial + Intrări − Ieșiri − Protocol (poate fi negativ → semnalat)
  stoc_final      numeric(14, 3) generated always as (stoc_initial + intrari - iesiri - protocol) stored,
  purchase_price  numeric(14, 4),
  package_qty     numeric(14, 4) not null check (package_qty > 0),
  sale_price      numeric(14, 4),
  portion_qty     numeric(14, 4) not null check (portion_qty > 0),
  min_stock       numeric(14, 3),
  -- Valoare vândută = (Ieșiri / Cantitate porție) × Preț porție  (protocolul NU generează venit)
  valoare_vanduta numeric(14, 2) generated always as (
    case when sale_price is null then null else round(iesiri / portion_qty * sale_price, 2) end
  ) stored,
  -- Valoare stoc = Stoc final × (Preț achiziție / Cantitate ambalaj)
  valoare_stoc    numeric(14, 2) generated always as (
    case when purchase_price is null then null
         else round((stoc_initial + intrari - iesiri - protocol) * purchase_price / package_qty, 2) end
  ) stored,
  valoare_protocol numeric(14, 2) generated always as (
    case when purchase_price is null then null else round(protocol * purchase_price / package_qty, 2) end
  ) stored,
  notes           text,
  version         integer not null default 1,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  unique (session_id, product_id)
);
create index if not exists bar_items_product_idx on public.bar_inventory_items (product_id);

-- ---------------------------------------------------------------------
-- Inventar Bar – Stoc pe ture
-- ---------------------------------------------------------------------
create table if not exists public.bar_shifts (
  id                    uuid primary key default gen_random_uuid(),
  barman_id             uuid references public.profiles (id) on delete set null,
  barman_name           text not null check (length(btrim(barman_name)) > 0),
  start_date            date not null,
  end_date              date not null,
  opened_at             timestamptz not null default now(),
  status                public.shift_status not null default 'deschisa',
  notes                 text,
  previous_shift_id     uuid references public.bar_shifts (id) on delete set null,
  needs_reconciliation  boolean not null default false,
  closed_at             timestamptz,
  closed_by             uuid,
  reopened_at           timestamptz,
  reopened_by           uuid,
  reopen_reason         text,
  client_request_id     uuid unique,
  version               integer not null default 1,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  updated_by            uuid,
  constraint bar_shifts_dates_chk check (end_date >= start_date)
);
create index if not exists bar_shifts_start_idx on public.bar_shifts (start_date desc);
create index if not exists bar_shifts_barman_idx on public.bar_shifts (barman_id);
-- O singură tură activă (deschisă / în desfășurare) la un moment dat.
create unique index if not exists bar_shifts_single_active_uq
  on public.bar_shifts ((true)) where status in ('deschisa', 'in_desfasurare');

create table if not exists public.bar_shift_items (
  id                    uuid primary key default gen_random_uuid(),
  shift_id              uuid not null references public.bar_shifts (id) on delete cascade,
  product_id            uuid not null references public.products (id) on delete restrict,
  product_name          text not null,
  category_name         text,
  unit                  public.unit_measure not null,
  stoc_initial          numeric(14, 3) not null default 0 check (stoc_initial >= 0),
  stoc_initial_original numeric(14, 3) not null default 0,
  intrari               numeric(14, 3) not null default 0 check (intrari >= 0),
  iesiri_fara_vanzare   numeric(14, 3) not null default 0 check (iesiri_fara_vanzare >= 0),
  protocol              numeric(14, 3) not null default 0 check (protocol >= 0),
  -- Stocul fizic de la finalul turei: NULL = necompletat (diferit de 0 = stoc zero).
  stoc_final            numeric(14, 3) check (stoc_final is null or stoc_final >= 0),
  -- Cantitate vândută = Stoc început + Intrări − Stoc final − Protocol − Ieșiri fără vânzare
  -- (protocolul este scăzut O SINGURĂ DATĂ).
  cantitate_vanduta     numeric(14, 3) generated always as (
    case when stoc_final is null then null
         else stoc_initial + intrari - stoc_final - protocol - iesiri_fara_vanzare end
  ) stored,
  purchase_price        numeric(14, 4),
  package_qty           numeric(14, 4) not null check (package_qty > 0),
  sale_price            numeric(14, 4),
  portion_qty           numeric(14, 4) not null check (portion_qty > 0),
  valoare_vanduta       numeric(14, 2) generated always as (
    case when stoc_final is null or sale_price is null then null
         else round((stoc_initial + intrari - stoc_final - protocol - iesiri_fara_vanzare)
                    / portion_qty * sale_price, 2) end
  ) stored,
  valoare_protocol      numeric(14, 2) generated always as (
    case when purchase_price is null then null else round(protocol * purchase_price / package_qty, 2) end
  ) stored,
  valoare_stoc_final    numeric(14, 2) generated always as (
    case when stoc_final is null or purchase_price is null then null
         else round(stoc_final * purchase_price / package_qty, 2) end
  ) stored,
  notes                 text,
  version               integer not null default 1,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  updated_by            uuid,
  unique (shift_id, product_id)
);
create index if not exists bar_shift_items_product_idx on public.bar_shift_items (product_id);

-- ---------------------------------------------------------------------
-- Inventar Bucătărie (lunar)
-- ---------------------------------------------------------------------
create table if not exists public.kitchen_inventory_sessions (
  id                    uuid primary key default gen_random_uuid(),
  inventory_date        date not null unique,
  status                public.session_status not null default 'ciorna',
  notes                 text,
  previous_session_id   uuid references public.kitchen_inventory_sessions (id) on delete set null,
  created_by            uuid,
  finalized_at          timestamptz,
  finalized_by          uuid,
  reopened_at           timestamptz,
  reopened_by           uuid,
  reopen_reason         text,
  version               integer not null default 1,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  updated_by            uuid
);
create index if not exists kitchen_sessions_status_idx on public.kitchen_inventory_sessions (status, inventory_date desc);

create table if not exists public.kitchen_inventory_items (
  id              uuid primary key default gen_random_uuid(),
  session_id      uuid not null references public.kitchen_inventory_sessions (id) on delete cascade,
  product_id      uuid not null references public.products (id) on delete restrict,
  product_name    text not null,
  category_name   text,
  unit            public.unit_measure not null,
  stoc_faptic     numeric(14, 3) check (stoc_faptic is null or stoc_faptic >= 0),
  purchase_price  numeric(14, 4),
  package_qty     numeric(14, 4) not null check (package_qty > 0),
  -- Valoare stoc = Stoc faptic × (Preț achiziție / Cantitate ambalaj)
  -- ex.: stoc în G, preț per KG → package_qty = 1000.
  valoare_stoc    numeric(14, 2) generated always as (
    case when stoc_faptic is null or purchase_price is null then null
         else round(stoc_faptic * purchase_price / package_qty, 2) end
  ) stored,
  notes           text,
  version         integer not null default 1,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  unique (session_id, product_id)
);
create index if not exists kitchen_items_product_idx on public.kitchen_inventory_items (product_id);

-- ---------------------------------------------------------------------
-- Mișcări de stoc (registru derivat la finalizare; un singur modul / locație)
-- ---------------------------------------------------------------------
create table if not exists public.stock_movements (
  id             uuid primary key default gen_random_uuid(),
  location_id    uuid not null references public.stock_locations (id) on delete restrict,
  product_id     uuid not null references public.products (id) on delete restrict,
  movement_type  public.movement_type not null,
  quantity       numeric(14, 3) not null,
  unit_cost      numeric(14, 6),
  unit_price     numeric(14, 6),
  movement_date  date not null,
  source_table   text not null,
  source_id      uuid not null,
  notes          text,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  -- Protecție împotriva scăderilor duble: o singură mișcare per sursă/produs/tip.
  constraint stock_movements_source_uq unique (source_table, source_id, product_id, movement_type)
);
create index if not exists stock_movements_loc_date_idx on public.stock_movements (location_id, movement_date);
create index if not exists stock_movements_product_idx on public.stock_movements (product_id);

-- ---------------------------------------------------------------------
-- Istoric prețuri
-- ---------------------------------------------------------------------
create table if not exists public.price_history (
  id              uuid primary key default gen_random_uuid(),
  product_id      uuid not null references public.products (id) on delete cascade,
  purchase_price  numeric(14, 4),
  package_qty     numeric(14, 4),
  sale_price      numeric(14, 4),
  portion_qty     numeric(14, 4),
  old_purchase_price numeric(14, 4),
  old_sale_price  numeric(14, 4),
  valid_from      timestamptz not null default now(),
  changed_by      uuid,
  reason          text,
  created_at      timestamptz not null default now()
);
create index if not exists price_history_product_idx on public.price_history (product_id, valid_from desc);

-- ---------------------------------------------------------------------
-- Jurnal de audit (permanent)
-- ---------------------------------------------------------------------
create table if not exists public.audit_logs (
  id           uuid primary key default gen_random_uuid(),
  occurred_at  timestamptz not null default now(),
  user_id      uuid,
  user_email   text,
  user_name    text,
  module       text not null,
  action       text not null,
  table_name   text,
  record_id    uuid,
  product_id   uuid,
  product_name text,
  old_values   jsonb,
  new_values   jsonb,
  reason       text
);
create index if not exists audit_logs_time_idx on public.audit_logs (occurred_at desc);
create index if not exists audit_logs_record_idx on public.audit_logs (record_id);
create index if not exists audit_logs_module_idx on public.audit_logs (module, occurred_at desc);

-- ---------------------------------------------------------------------
-- Istoric importuri
-- ---------------------------------------------------------------------
create table if not exists public.import_history (
  id             uuid primary key default gen_random_uuid(),
  import_type    text not null,
  file_name      text,
  file_hash      text,
  target_id      uuid,
  rows_total     integer not null default 0,
  rows_imported  integer not null default 0,
  rows_updated   integer not null default 0,
  rows_skipped   integer not null default 0,
  summary        jsonb,
  created_by     uuid,
  created_at     timestamptz not null default now()
);
create index if not exists import_history_hash_idx on public.import_history (import_type, file_hash);

-- ---------------------------------------------------------------------
-- Setări aplicație
-- ---------------------------------------------------------------------
create table if not exists public.app_settings (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique,
  value       jsonb not null,
  description text,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);

-- ---------------------------------------------------------------------
-- Copii de siguranță stocate pe server (create automat înainte de restaurare)
-- ---------------------------------------------------------------------
create table if not exists public.backups (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('manual', 'pre_restaurare')),
  label       text,
  data        jsonb not null,
  size_bytes  integer,
  created_by  uuid,
  created_at  timestamptz not null default now()
);
