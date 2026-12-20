-- LUXZ GLOBAL CENTER — verificación segura de depósitos Binance Pay
-- NUEVA migración incremental: no reemplaza ni modifica migraciones previas.
-- Ejecutar UNA SOLA VEZ en Supabase > SQL Editor, después de WALLET_MIGRATION.sql
-- y WALLET_CODES_MIGRATION.sql.
--
-- SEGURIDAD:
-- - La aprobación y acreditación de saldo SOLO puede ejecutarla service_role
--   desde el servidor (Netlify Function), nunca desde el navegador.
-- - binance_transaction_id es único para impedir doble acreditación.

alter table public.wallet_deposits
  add column if not exists binance_transaction_id text;

create unique index if not exists wallet_deposits_binance_tx_uidx
  on public.wallet_deposits (binance_transaction_id)
  where binance_transaction_id is not null;

create unique index if not exists wallet_transactions_deposit_uidx
  on public.wallet_transactions (deposit_id)
  where deposit_id is not null and transaction_type = 'deposito';

create or replace function public.approve_wallet_deposit_binance(
  p_deposit_id uuid,
  p_user_id uuid,
  p_binance_transaction_id text,
  p_amount_usdt numeric
)
returns table (
  deposit_id uuid,
  status text,
  amount_usdt numeric,
  already_approved boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deposit public.wallet_deposits%rowtype;
  v_tx_id text := btrim(coalesce(p_binance_transaction_id, ''));
begin
  if v_tx_id = '' then
    raise exception 'El identificador de transacción de Binance es obligatorio.';
  end if;

  select *
    into v_deposit
    from public.wallet_deposits
   where id = p_deposit_id
     for update;

  if not found then
    raise exception 'Solicitud de depósito no encontrada.';
  end if;

  if v_deposit.user_id <> p_user_id then
    raise exception 'La solicitud no pertenece al usuario autenticado.';
  end if;

  if v_deposit.method <> 'Binance' then
    raise exception 'La solicitud no corresponde al método Binance.';
  end if;

  if p_amount_usdt is null or round(p_amount_usdt, 2) <> v_deposit.amount_usdt then
    raise exception 'El monto recibido no coincide con el monto solicitado.';
  end if;

  if v_deposit.status = 'aprobado' then
    if v_deposit.binance_transaction_id = v_tx_id then
      deposit_id := v_deposit.id;
      status := v_deposit.status;
      amount_usdt := v_deposit.amount_usdt;
      already_approved := true;
      return next;
      return;
    end if;
    raise exception 'La solicitud ya fue aprobada con otra transacción.';
  end if;

  if v_deposit.status <> 'pendiente' then
    raise exception 'La solicitud ya no está pendiente de revisión.';
  end if;

  update public.wallet_deposits
     set status = 'aprobado',
         reviewed_at = now(),
         payment_reference = v_tx_id,
         binance_transaction_id = v_tx_id
   where id = v_deposit.id;

  insert into public.wallet_transactions (
    user_id,
    amount_usdt,
    transaction_type,
    description,
    deposit_id
  )
  values (
    v_deposit.user_id,
    v_deposit.amount_usdt,
    'deposito',
    'Depósito Binance Pay · ' || coalesce(v_deposit.deposit_code, v_tx_id),
    v_deposit.id
  );

  insert into public.notifications (
    user_id,
    title,
    body
  )
  values (
    v_deposit.user_id,
    'Pago Binance recibido',
    'Confirmamos tu pago de ' || to_char(v_deposit.amount_usdt, 'FM999999990.00') ||
    ' USDT (' || coalesce(v_deposit.deposit_code, v_tx_id) ||
    '). El saldo ya fue acreditado en tu monedero.'
  );

  deposit_id := v_deposit.id;
  status := 'aprobado';
  amount_usdt := v_deposit.amount_usdt;
  already_approved := false;
  return next;
end;
$$;

revoke all on function public.approve_wallet_deposit_binance(uuid, uuid, text, numeric) from public;
revoke all on function public.approve_wallet_deposit_binance(uuid, uuid, text, numeric) from anon;
revoke all on function public.approve_wallet_deposit_binance(uuid, uuid, text, numeric) from authenticated;
grant execute on function public.approve_wallet_deposit_binance(uuid, uuid, text, numeric) to service_role;

notify pgrst, 'reload schema';
