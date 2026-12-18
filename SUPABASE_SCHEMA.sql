-- LUXZ GLOBAL CENTER: esquema inicial para Supabase
-- Ejecutar en Supabase > SQL Editor. Activar confirmación de correo en Auth.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 username text unique check (username is null or char_length(username) between 3 and 24),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);

create table if not exists public.orders (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 game_name text not null, product_name text not null, status text not null default 'pendiente' check (status in ('pendiente','pago_verificado','en_proceso','completado','cancelado','reembolsado')),
 total_usdt numeric(12,2) not null default 0 check (total_usdt >= 0), created_at timestamptz not null default now()
);
create table if not exists public.notifications (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 title text not null, body text, read_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.gem_missions (
 id uuid primary key default gen_random_uuid(), title text not null, description text, reward_gems integer not null default 0 check (reward_gems between 0 and 1000),
 active boolean not null default true, sort_order integer not null default 0
);
create table if not exists public.gem_transactions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 amount integer not null check (amount <> 0), reason text not null, order_id uuid references public.orders(id), created_at timestamptz not null default now()
);

-- Crear perfil al registrarse.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
 insert into public.profiles(id, username) values (new.id, nullif(new.raw_user_meta_data->>'username','')) on conflict (id) do nothing;
 return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.orders enable row level security;
alter table public.notifications enable row level security;
alter table public.gem_missions enable row level security;
alter table public.gem_transactions enable row level security;

drop policy if exists "profile select own" on public.profiles; create policy "profile select own" on public.profiles for select to authenticated using (auth.uid()=id);
drop policy if exists "profile insert own" on public.profiles; create policy "profile insert own" on public.profiles for insert to authenticated with check (auth.uid()=id);
drop policy if exists "profile update own" on public.profiles; create policy "profile update own" on public.profiles for update to authenticated using (auth.uid()=id) with check (auth.uid()=id);
drop policy if exists "orders read own" on public.orders; create policy "orders read own" on public.orders for select to authenticated using (auth.uid()=user_id);
drop policy if exists "notifications read own" on public.notifications; create policy "notifications read own" on public.notifications for select to authenticated using (auth.uid()=user_id);
drop policy if exists "notifications mark own read" on public.notifications; create policy "notifications mark own read" on public.notifications for update to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
drop policy if exists "missions public read" on public.gem_missions; create policy "missions public read" on public.gem_missions for select to authenticated using (active=true);
drop policy if exists "gem history own read" on public.gem_transactions; create policy "gem history own read" on public.gem_transactions for select to authenticated using (auth.uid()=user_id);

-- No se permite al navegador insertar/modificar pedidos ni movimientos de gemas.
-- El backend administrativo deberá hacerlo solo después de verificar pago y entrega.
insert into public.gem_missions(title,description,reward_gems,sort_order)
select 'Primera recarga completada','Recibe gemas cuando tu primera recarga se verifique y complete.',10,1
where not exists (select 1 from public.gem_missions where title='Primera recarga completada');
