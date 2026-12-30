-- Incremental migration: owner-managed exchange rates, product prices and Central One sync.
-- Run in Supabase SQL Editor after CATALOG_MANAGEMENT_MIGRATION.sql.

create table if not exists public.exchange_rate_settings (
  currency text primary key check (currency in ('ARS', 'VES', 'COP')),
  rate numeric(20,6) not null check (rate > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

create table if not exists public.catalog_price_overrides (
  sku text primary key,
  mode text not null default 'automatic' check (mode in ('automatic', 'manual')),
  manual_usdt numeric(20,6),
  automatic_usdt numeric(20,6),
  sale_usdt numeric(20,6),
  central_one_cost_usdt numeric(20,6),
  is_active boolean not null default true,
  last_synced_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  check (
    (mode = 'manual' and manual_usdt is not null and manual_usdt > 0)
    or
    (mode = 'automatic' and sale_usdt is not null and sale_usdt > 0)
  )
);

create table if not exists public.central_one_sync_settings (
  id boolean primary key default true check (id),
  frequency_hours integer,
  margin_percent numeric(8,3) not null default 3 check (margin_percent >= 0 and margin_percent <= 500),
  last_sync_at timestamptz,
  next_sync_at timestamptz,
  last_status text not null default 'pending' check (last_status in ('pending', 'success', 'error')),
  last_error text,
  updated_at timestamptz not null default now()
);

insert into public.central_one_sync_settings (id, frequency_hours)
values (true, 6)
on conflict (id) do nothing;

create table if not exists public.central_one_sync_history (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null check (status in ('success', 'error')),
  products_checked integer not null default 0,
  products_updated integer not null default 0,
  products_errors integer not null default 0,
  error_message text
);

alter table public.exchange_rate_settings enable row level security;
alter table public.catalog_price_overrides enable row level security;
alter table public.central_one_sync_settings enable row level security;
alter table public.central_one_sync_history enable row level security;

drop policy if exists "exchange_rate_settings_public_read" on public.exchange_rate_settings;
create policy "exchange_rate_settings_public_read"
  on public.exchange_rate_settings for select using (true);

drop policy if exists "catalog_price_overrides_public_read" on public.catalog_price_overrides;
create policy "catalog_price_overrides_public_read"
  on public.catalog_price_overrides for select using (is_active = true);
