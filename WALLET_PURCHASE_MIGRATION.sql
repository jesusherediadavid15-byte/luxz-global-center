-- LUXZ GLOBAL CENTER — compras atómicas e idempotentes con saldo LGC
-- NUEVA migración incremental: no reemplaza ni modifica migraciones previas.
-- Ejecutar UNA SOLA VEZ en Supabase > SQL Editor, después de SUPABASE_SCHEMA.sql,
-- WALLET_MIGRATION.sql, WALLET_CODES_MIGRATION.sql y WALLET_BINANCE_VERIFICATION_MIGRATION.sql.
--
-- SEGURIDAD:
-- - El navegador NO puede descontar saldo, insertar pedidos ni alterar wallet_purchases.
-- - purchase_with_wallet SOLO puede ejecutarla service_role desde el servidor.
-- - pg_advisory_xact_lock impide doble gasto por solicitudes concurrentes del mismo usuario.
-- - idempotency_key único por usuario impide cobrar dos veces el mismo intento.

create table if not exists public.wallet_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key text not null check (char_length(idempotency_key) between 16 and 80),
  total_usdt numeric(12,2) not null check (total_usdt > 0),
  item_count integer not null check (item_count > 0),
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

alter table public.wallet_purchases enable row level security;

drop policy if exists "wallet purchases read own" on public.wallet_purchases;
create policy "wallet purchases read own" on public.wallet_purchases
  for select to authenticated using (auth.uid() = user_id);

alter table public.orders
  add column if not exists sku text,
  add column if not exists player_data jsonb,
  add column if not exists purchase_id uuid references public.wallet_purchases(id);

create or replace function public.purchase_with_wallet(
  p_user_id uuid,
  p_idempotency_key text,
  p_items jsonb
)
returns table (
  purchase_id uuid,
  total_usdt numeric,
  item_count integer,
  balance_after numeric,
  already_processed boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := btrim(coalesce(p_idempotency_key, ''));
  v_existing public.wallet_purchases%rowtype;
  v_purchase_id uuid;
  v_total numeric(12,2) := 0;
  v_count integer := 0;
  v_balance numeric(12,2) := 0;
  v_item jsonb;
  v_item_price numeric(12,2);
  v_summary text := '';
begin
  if p_user_id is null then
    raise exception 'Usuario no válido.';
  end if;

  if char_length(v_key) < 16 or char_length(v_key) > 80 then
    raise exception 'Clave de idempotencia inválida.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido debe contener al menos un producto.';
  end if;

  -- Serializa operaciones del mismo usuario para impedir doble gasto concurrente.
  perform pg_advisory_xact_lock(hashtext(p_user_id::text));

  select *
    into v_existing
    from public.wallet_purchases
   where user_id = p_user_id
     and idempotency_key = v_key;

  if found then
    select coalesce(sum(wt.amount_usdt), 0)
      into v_balance
      from public.wallet_transactions wt
     where wt.user_id = p_user_id;

    purchase_id := v_existing.id;
    total_usdt := v_existing.total_usdt;
    item_count := v_existing.item_count;
    balance_after := round(v_balance, 2);
    already_processed := true;
    return next;
    return;
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_item_price := round(coalesce((v_item->>'price_usdt')::numeric, 0), 2);
    if v_item_price <= 0 then
      raise exception 'Precio de producto inválido.';
    end if;
    v_total := v_total + v_item_price;
    v_count := v_count + 1;
    if v_summary = '' then
      v_summary := coalesce(v_item->>'game_name', '') || ' · ' || coalesce(v_item->>'product_name', '');
    end if;
  end loop;

  if v_count > 1 then
    v_summary := v_summary || ' (+' || (v_count - 1)::text || ' más)';
  end if;

  select coalesce(sum(wt.amount_usdt), 0)
    into v_balance
    from public.wallet_transactions wt
   where wt.user_id = p_user_id;

  if round(v_balance, 2) < v_total then
    raise exception 'Saldo insuficiente.';
  end if;

  insert into public.wallet_purchases (user_id, idempotency_key, total_usdt, item_count)
  values (p_user_id, v_key, v_total, v_count)
  returning id into v_purchase_id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    insert into public.orders (
      user_id,
      game_name,
      product_name,
      status,
      total_usdt,
      sku,
      player_data,
      purchase_id
    )
    values (
      p_user_id,
      coalesce(v_item->>'game_name', ''),
      coalesce(v_item->>'product_name', ''),
      'pago_verificado',
      round((v_item->>'price_usdt')::numeric, 2),
      nullif(v_item->>'sku', ''),
      coalesce(v_item->'player_data', '{}'::jsonb),
      v_purchase_id
    );
  end loop;

  insert into public.wallet_transactions (
    user_id,
    amount_usdt,
    transaction_type,
    description
  )
  values (
    p_user_id,
    -v_total,
    'compra',
    'Compra con saldo LGC · ' || v_summary
  );

  insert into public.notifications (
    user_id,
    title,
    body
  )
  values (
    p_user_id,
    'Compra confirmada con saldo',
    'Descontamos ' || to_char(v_total, 'FM999999990.00') ||
    ' USDT por: ' || v_summary || '. Tu pedido quedó verificado y pendiente de entrega.'
  );

  purchase_id := v_purchase_id;
  total_usdt := v_total;
  item_count := v_count;
  balance_after := round(v_balance - v_total, 2);
  already_processed := false;
  return next;
end;
$$;

revoke all on function public.purchase_with_wallet(uuid, text, jsonb) from public;
revoke all on function public.purchase_with_wallet(uuid, text, jsonb) from anon;
revoke all on function public.purchase_with_wallet(uuid, text, jsonb) from authenticated;
grant execute on function public.purchase_with_wallet(uuid, text, jsonb) to service_role;

notify pgrst, 'reload schema';
