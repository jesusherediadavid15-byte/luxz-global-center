-- LUXZ GLOBAL CENTER — códigos únicos para solicitudes de depósito
-- NUEVA migración incremental: no vuelve a crear ni reemplaza las tablas del monedero.
-- Ejecutar UNA SOLA VEZ en Supabase > SQL Editor, después de WALLET_MIGRATION.sql.
-- Los códigos duran 30 minutos. Esta migración NO conecta Binance ni acredita saldo.

alter table public.wallet_deposits
  add column if not exists deposit_code text,
  add column if not exists expires_at timestamptz;

create unique index if not exists wallet_deposits_deposit_code_uidx
  on public.wallet_deposits (deposit_code)
  where deposit_code is not null;

create or replace function public.create_wallet_deposit_with_code(
  p_country text,
  p_method text,
  p_amount_usdt numeric
)
returns table (id uuid, deposit_code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_code text;
  v_id uuid;
  v_expires timestamptz;
  v_attempt integer;
begin
  if v_user_id is null then
    raise exception 'Debes iniciar sesión para crear un depósito.';
  end if;

  if p_amount_usdt is null or p_amount_usdt < 0.10 or p_amount_usdt > 10000 then
    raise exception 'El monto debe estar entre 0.10 y 10000 USDT.';
  end if;

  if not (
    (p_country = 'AR' and p_method in ('Binance', 'Mercado Pago')) or
    (p_country in ('VE', 'CO') and p_method = 'Binance')
  ) then
    raise exception 'Método de pago no permitido para el país seleccionado.';
  end if;

  for v_attempt in 1..5 loop
    -- Diez caracteres hexadecimales derivados de UUID aleatorio.
    v_code := 'LXZ-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    v_expires := now() + interval '30 minutes';
    begin
      insert into public.wallet_deposits
        (user_id, country, method, amount_usdt, status, deposit_code, expires_at)
      values
        (v_user_id, p_country, p_method, round(p_amount_usdt, 2), 'pendiente', v_code, v_expires)
      returning wallet_deposits.id into v_id;

      id := v_id;
      deposit_code := v_code;
      expires_at := v_expires;
      return next;
      return;
    exception when unique_violation then
      -- En la improbable colisión se genera otro código.
    end;
  end loop;

  raise exception 'No se pudo generar un código único. Inténtalo nuevamente.';
end;
$$;

revoke all on function public.create_wallet_deposit_with_code(text, text, numeric) from public;
grant execute on function public.create_wallet_deposit_with_code(text, text, numeric) to authenticated;

-- No se crean políticas para que el navegador pueda aprobar depósitos ni insertar saldo.
