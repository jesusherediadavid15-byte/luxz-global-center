-- Incremental migration: Owner-managed dynamic catalog (games & Central One SKUs)
-- Run in Supabase SQL Editor after ADMIN_OPERATIONS_MIGRATION.sql.

create table if not exists public.catalog_games (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,31}$'),
  name text not null check (char_length(trim(name)) between 2 and 60),
  logo text not null check (char_length(trim(logo)) between 1 and 400),
  subtitle text not null default 'Paquetes disponibles' check (char_length(trim(subtitle)) <= 120),
  player_field_label text not null default 'ID de jugador' check (char_length(trim(player_field_label)) between 2 and 60),
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.catalog_items (
  id uuid primary key default gen_random_uuid(),
  game_id text not null references public.catalog_games(id) on delete cascade,
  sku text not null unique check (char_length(trim(sku)) between 3 and 64),
  name text not null check (char_length(trim(name)) between 2 and 80),
  item_group text check (item_group is null or char_length(trim(item_group)) <= 60),
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists catalog_items_game_id_idx on public.catalog_items (game_id, sort_order);

alter table public.catalog_games enable row level security;
alter table public.catalog_items enable row level security;

drop policy if exists "catalog_games_public_read" on public.catalog_games;
create policy "catalog_games_public_read"
  on public.catalog_games
  for select
  using (is_active = true);

drop policy if exists "catalog_items_public_read" on public.catalog_items;
create policy "catalog_items_public_read"
  on public.catalog_items
  for select
  using (is_active = true);
