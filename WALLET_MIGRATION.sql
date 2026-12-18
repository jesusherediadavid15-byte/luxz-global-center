-- LUXZ GLOBAL CENTER — monedero USDT y solicitudes de depósito
-- Ejecutar UNA SOLA VEZ en Supabase > SQL Editor después del esquema base.
-- No acredita saldo automáticamente. La aprobación debe realizarla el backend/administrador
-- después de verificar el dinero recibido fuera de la captura o referencia enviada.

create table if not exists public.wallet_deposits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  country text not null check (country in ('AR','VE','CO')),
  method text not null check (
    (country = 'AR' and method in ('Binance','Mercado Pago')) or
    (country in ('VE','CO') and method = 'Binance')
  ),
  amount_usdt numeric(12,2) not null check (amount_usdt >= 0.10),
  payment_reference text,
  status text not null default 'pendiente' check (status in ('pendiente','aprobado','rechazado')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create table if not exists public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount_usdt numeric(12,2) not null check (amount_usdt <> 0),
  transaction_type text not null check (transaction_type in ('deposito','compra','reembolso','ajuste')),
  description text not null,
  deposit_id uuid references public.wallet_deposits(id),
  created_at timestamptz not null default now()
);

alter table public.wallet_deposits enable row level security;
alter table public.wallet_transactions enable row level security;

drop policy if exists "wallet deposits read own" on public.wallet_deposits;
create policy "wallet deposits read own" on public.wallet_deposits
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "wallet deposits create own pending" on public.wallet_deposits;
create policy "wallet deposits create own pending" on public.wallet_deposits
  for insert to authenticated with check (auth.uid() = user_id and status = 'pendiente');

drop policy if exists "wallet transactions read own" on public.wallet_transactions;
create policy "wallet transactions read own" on public.wallet_transactions
  for select to authenticated using (auth.uid() = user_id);

-- Intencionalmente NO hay políticas de UPDATE/DELETE/INSERT para wallet_transactions
-- ni de UPDATE para wallet_deposits. El navegador no puede aprobar depósitos ni alterar saldos.
