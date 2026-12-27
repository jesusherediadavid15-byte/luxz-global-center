-- Incremental migration: Luxz Gemas bonus per SKU, hybrid redemption rate, atomic redemption & order reversal
-- Run ONCE in Supabase > SQL Editor after ADMIN_OPERATIONS_MIGRATION.sql, WALLET_PURCHASE_MIGRATION.sql
-- and MERCADO_PAGO_RECEIPTS_MIGRATION.sql.
--
-- SECURITY:
-- - gem_settings and sku_gem_rules are readable publicly and writable ONLY via service_role.
-- - Bonus gems are credited idempotently ONLY when an order transitions to 'completado'.
-- - Redeemed orders always have bonus_gems = 0 and payment_method = 'Luxz Gemas' (no infinite loops).
-- - Refunding an order reverses granted bonus gems or refunds redeemed gems atomically.

create table if not exists public.gem_settings (
  id text primary key default 'default' check (id = 'default'),
  gems_per_usdt integer not null default 0 check (gems_per_usdt between 0 and 100000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.gem_settings (id)
values ('default')
on conflict (id) do nothing;

alter table public.gem_settings enable row level security;
grant select on public.gem_settings to anon, authenticated;

drop policy if exists "gem_settings_public_read" on public.gem_settings;
create policy "gem_settings_public_read"
  on public.gem_settings
  for select
  to anon, authenticated
  using (true);

create table if not exists public.sku_gem_rules (
  sku text primary key check (char_length(trim(sku)) between 3 and 64),
  bonus_gems integer not null default 0 check (bonus_gems between 0 and 100000),
  redeem_enabled boolean not null default true,
  redeem_gems_override integer check (redeem_gems_override is null or redeem_gems_override between 1 and 1000000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.sku_gem_rules enable row level security;
grant select on public.sku_gem_rules to anon, authenticated;

drop policy if exists "sku_gem_rules_public_read" on public.sku_gem_rules;
create policy "sku_gem_rules_public_read"
  on public.sku_gem_rules
  for select
  to anon, authenticated
  using (true);

-- Intentionally NO browser insert/update/delete policies on gem_settings or sku_gem_rules.

alter table public.orders
  add column if not exists bonus_gems integer not null default 0 check (bonus_gems between 0 and 100000),
  add column if not exists redeemed_gems integer not null default 0 check (redeemed_gems between 0 and 1000000);

alter table public.gem_transactions
  add column if not exists entry_type text not null default 'bono'
  check (entry_type in ('bono', 'canje', 'reverso', 'reembolso_canje', 'mision', 'ajuste'));

create unique index if not exists gem_transactions_order_bono_uidx
  on public.gem_transactions (order_id)
  where order_id is not null and entry_type = 'bono';

create unique index if not exists gem_transactions_order_reverso_uidx
  on public.gem_transactions (order_id)
  where order_id is not null and entry_type = 'reverso';

create unique index if not exists gem_transactions_order_reembolso_canje_uidx
  on public.gem_transactions (order_id)
  where order_id is not null and entry_type = 'reembolso_canje';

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
  v_item_bonus integer;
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

  insert into public.wallet_transactions (user_id, amount_usdt, transaction_type, description)
  values (p_user_id, -v_total, 'compra', 'Compra con saldo LGC · ' || v_summary);

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_item_price := round(coalesce((v_item->>'price_usdt')::numeric, 0), 2);
    v_item_bonus := greatest(0, least(100000, coalesce((v_item->>'bonus_gems')::integer, 0)));
    insert into public.orders (
      user_id,
      game_name,
      product_name,
      status,
      total_usdt,
      sku,
      player_data,
      purchase_id,
      payment_method,
      bonus_gems
    )
    values (
      p_user_id,
      coalesce(v_item->>'game_name', ''),
      coalesce(v_item->>'product_name', ''),
      'pago_verificado',
      v_item_price,
      nullif(btrim(coalesce(v_item->>'sku', '')), ''),
      case
        when jsonb_typeof(v_item->'player_data') = 'object' then v_item->'player_data'
        else '{}'::jsonb
      end,
      v_purchase_id,
      'Saldo LGC',
      v_item_bonus
    );
  end loop;

  insert into public.notifications (user_id, title, body)
  values (
    p_user_id,
    'Pedido pagado con Saldo LGC',
    v_summary || ' — Total: ' || to_char(v_total, 'FM999999990.00') ||
    ' USDT. Tu recarga quedó verificada y pendiente de entrega.'
  );

  purchase_id := v_purchase_id;
  total_usdt := v_total;
  item_count := v_count;
  balance_after := round(v_balance - v_total, 2);
  already_processed := false;
  return next;
end;
$$;

create or replace function public.create_mercadopago_orders(
  p_user_id uuid,
  p_idempotency_key text,
  p_receipt_path text,
  p_items jsonb
)
returns table (
  order_ids uuid[],
  total_usdt numeric,
  item_count integer,
  already_processed boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := btrim(coalesce(p_idempotency_key, ''));
  v_receipt text := btrim(coalesce(p_receipt_path, ''));
  v_existing_ids uuid[];
  v_existing_total numeric(12,2);
  v_existing_count integer;
  v_order_ids uuid[] := array[]::uuid[];
  v_new_id uuid;
  v_total numeric(12,2) := 0;
  v_count integer := 0;
  v_item jsonb;
  v_item_price numeric(12,2);
  v_item_bonus integer;
  v_summary text := '';
begin
  if p_user_id is null then
    raise exception 'Usuario no válido.';
  end if;

  if char_length(v_key) < 16 or char_length(v_key) > 80 then
    raise exception 'Clave de idempotencia inválida.';
  end if;

  if char_length(v_receipt) < 10 or char_length(v_receipt) > 300 then
    raise exception 'Comprobante requerido.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido debe contener al menos un producto.';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_user_id::text));

  select array_agg(o.id order by o.created_at asc),
         coalesce(sum(o.total_usdt), 0),
         count(*)::integer
    into v_existing_ids, v_existing_total, v_existing_count
    from public.orders o
   where o.user_id = p_user_id
     and o.idempotency_key = v_key;

  if coalesce(v_existing_count, 0) > 0 then
    order_ids := v_existing_ids;
    total_usdt := round(v_existing_total, 2);
    item_count := v_existing_count;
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
    v_item_bonus := greatest(0, least(100000, coalesce((v_item->>'bonus_gems')::integer, 0)));

    insert into public.orders (
      user_id,
      game_name,
      product_name,
      status,
      total_usdt,
      sku,
      player_data,
      payment_method,
      receipt_path,
      receipt_uploaded_at,
      idempotency_key,
      bonus_gems
    )
    values (
      p_user_id,
      coalesce(v_item->>'game_name', ''),
      coalesce(v_item->>'product_name', ''),
      'pendiente',
      v_item_price,
      nullif(btrim(coalesce(v_item->>'sku', '')), ''),
      case
        when jsonb_typeof(v_item->'player_data') = 'object' then v_item->'player_data'
        else '{}'::jsonb
      end,
      'Mercado Pago',
      v_receipt,
      now(),
      v_key,
      v_item_bonus
    )
    returning id into v_new_id;

    v_order_ids := array_append(v_order_ids, v_new_id);
    v_total := v_total + v_item_price;
    v_count := v_count + 1;
    if v_summary = '' then
      v_summary := coalesce(v_item->>'game_name', '') || ' · ' || coalesce(v_item->>'product_name', '');
    end if;
  end loop;

  if v_count > 1 then
    v_summary := v_summary || ' (+' || (v_count - 1)::text || ' más)';
  end if;

  insert into public.notifications (user_id, title, body)
  values (
    p_user_id,
    'Pedido recibido (Mercado Pago)',
    v_summary || ' — Comprobante adjunto (' || to_char(v_total, 'FM999999990.00') ||
    ' USDT). Queda pendiente de revisión manual por un administrador.'
  );

  order_ids := v_order_ids;
  total_usdt := round(v_total, 2);
  item_count := v_count;
  already_processed := false;
  return next;
end;
$$;

create or replace function public.redeem_with_gems(
  p_user_id uuid,
  p_idempotency_key text,
  p_items jsonb
)
returns table (
  order_ids uuid[],
  total_gems integer,
  item_count integer,
  balance_after integer,
  already_processed boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := btrim(coalesce(p_idempotency_key, ''));
  v_existing_ids uuid[];
  v_existing_total integer;
  v_existing_count integer;
  v_order_ids uuid[] := array[]::uuid[];
  v_new_id uuid;
  v_total integer := 0;
  v_count integer := 0;
  v_balance integer := 0;
  v_item jsonb;
  v_item_gems integer;
  v_summary text := '';
begin
  if p_user_id is null then
    raise exception 'Usuario no válido.';
  end if;

  if char_length(v_key) < 16 or char_length(v_key) > 80 then
    raise exception 'Clave de idempotencia inválida.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El canje debe contener al menos un producto.';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_user_id::text));

  select array_agg(o.id order by o.created_at asc),
         coalesce(sum(o.redeemed_gems), 0)::integer,
         count(*)::integer
    into v_existing_ids, v_existing_total, v_existing_count
    from public.orders o
   where o.user_id = p_user_id
     and o.idempotency_key = v_key
     and o.payment_method = 'Luxz Gemas';

  if coalesce(v_existing_count, 0) > 0 then
    select coalesce(sum(gt.amount), 0)::integer
      into v_balance
      from public.gem_transactions gt
     where gt.user_id = p_user_id;

    order_ids := v_existing_ids;
    total_gems := v_existing_total;
    item_count := v_existing_count;
    balance_after := v_balance;
    already_processed := true;
    return next;
    return;
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_item_gems := coalesce((v_item->>'gems_cost')::integer, 0);
    if v_item_gems <= 0 then
      raise exception 'Costo en gemas inválido.';
    end if;
    v_total := v_total + v_item_gems;
    v_count := v_count + 1;
    if v_summary = '' then
      v_summary := coalesce(v_item->>'game_name', '') || ' · ' || coalesce(v_item->>'product_name', '');
    end if;
  end loop;

  if v_count > 1 then
    v_summary := v_summary || ' (+' || (v_count - 1)::text || ' más)';
  end if;

  select coalesce(sum(gt.amount), 0)::integer
    into v_balance
    from public.gem_transactions gt
   where gt.user_id = p_user_id;

  if v_balance < v_total then
    raise exception 'Saldo de Luxz Gemas insuficiente.';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_item_gems := coalesce((v_item->>'gems_cost')::integer, 0);

    insert into public.orders (
      user_id,
      game_name,
      product_name,
      status,
      total_usdt,
      sku,
      player_data,
      payment_method,
      bonus_gems,
      redeemed_gems,
      idempotency_key
    )
    values (
      p_user_id,
      coalesce(v_item->>'game_name', ''),
      coalesce(v_item->>'product_name', ''),
      'pago_verificado',
      0,
      nullif(btrim(coalesce(v_item->>'sku', '')), ''),
      case
        when jsonb_typeof(v_item->'player_data') = 'object' then v_item->'player_data'
        else '{}'::jsonb
      end,
      'Luxz Gemas',
      0,
      v_item_gems,
      v_key
    )
    returning id into v_new_id;

    insert into public.gem_transactions (user_id, amount, reason, order_id, entry_type)
    values (
      p_user_id,
      -v_item_gems,
      'Canje · ' || coalesce(v_item->>'game_name', '') || ' · ' || coalesce(v_item->>'product_name', ''),
      v_new_id,
      'canje'
    );

    v_order_ids := array_append(v_order_ids, v_new_id);
  end loop;

  insert into public.notifications (user_id, title, body)
  values (
    p_user_id,
    'Canje con Luxz Gemas confirmado',
    v_summary || ' — Se descontaron ' || v_total::text ||
    ' Luxz Gemas. Tu recarga quedó pendiente de entrega.'
  );

  order_ids := v_order_ids;
  total_gems := v_total;
  item_count := v_count;
  balance_after := v_balance - v_total;
  already_processed := false;
  return next;
end;
$$;

create or replace function public.admin_update_order_status(
  p_actor_user_id uuid,
  p_order_id uuid,
  p_next_status text,
  p_note text default null
)
returns table (
  order_id uuid,
  status text,
  refunded_usdt numeric,
  already_processed boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_next text := btrim(coalesce(p_next_status, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_refund numeric(12,2) := 0;
  v_granted_gems integer := 0;
  v_reversed_gems integer := 0;
  v_refunded_gems integer := 0;
  v_allowed boolean := false;
begin
  if not exists (select 1 from public.admin_users where user_id = p_actor_user_id) then
    raise exception 'No tienes permisos de administrador.';
  end if;

  if v_next not in ('pago_verificado', 'en_proceso', 'completado', 'cancelado', 'reembolsado') then
    raise exception 'Estado de pedido inválido.';
  end if;

  select *
    into v_order
    from public.orders
   where id = p_order_id
     for update;

  if not found then
    raise exception 'Pedido no encontrado.';
  end if;

  if v_order.status = v_next then
    order_id := v_order.id;
    status := v_order.status;
    refunded_usdt := 0;
    already_processed := true;
    return next;
    return;
  end if;

  v_allowed := (
    (v_order.status = 'pendiente' and v_next in ('pago_verificado', 'cancelado')) or
    (v_order.status = 'pago_verificado' and v_next in ('en_proceso', 'completado', 'reembolsado')) or
    (v_order.status = 'en_proceso' and v_next in ('completado', 'reembolsado')) or
    (v_order.status = 'completado' and v_next = 'reembolsado')
  );

  if not v_allowed then
    raise exception 'Transición de estado no permitida desde % hacia %.', v_order.status, v_next;
  end if;

  update public.orders
     set status = v_next
   where id = v_order.id;

  if v_next = 'completado'
     and coalesce(v_order.bonus_gems, 0) > 0
     and coalesce(v_order.payment_method, '') <> 'Luxz Gemas' then
    insert into public.gem_transactions (user_id, amount, reason, order_id, entry_type)
    values (
      v_order.user_id,
      v_order.bonus_gems,
      'Bono por recarga · ' || v_order.game_name || ' · ' || v_order.product_name,
      v_order.id,
      'bono'
    )
    on conflict (order_id) where order_id is not null and entry_type = 'bono' do nothing;

    if found then
      v_granted_gems := v_order.bonus_gems;
    end if;
  end if;

  if v_next = 'reembolsado' then
    if coalesce(v_order.payment_method, '') = 'Luxz Gemas' and coalesce(v_order.redeemed_gems, 0) > 0 then
      insert into public.gem_transactions (user_id, amount, reason, order_id, entry_type)
      values (
        v_order.user_id,
        v_order.redeemed_gems,
        'Reembolso de canje · ' || v_order.game_name || ' · ' || v_order.product_name,
        v_order.id,
        'reembolso_canje'
      )
      on conflict (order_id) where order_id is not null and entry_type = 'reembolso_canje' do nothing;

      if found then
        v_refunded_gems := v_order.redeemed_gems;
      end if;
    elsif v_order.total_usdt > 0 then
      v_refund := v_order.total_usdt;
      insert into public.wallet_transactions (
        user_id,
        amount_usdt,
        transaction_type,
        description
      )
      values (
        v_order.user_id,
        v_refund,
        'reembolso',
        'Reembolso pedido · ' || v_order.game_name || ' · ' || v_order.product_name
      );
    end if;

    select coalesce(sum(gt.amount), 0)::integer
      into v_reversed_gems
      from public.gem_transactions gt
     where gt.order_id = v_order.id
       and gt.entry_type = 'bono'
       and gt.amount > 0;

    if v_reversed_gems > 0 then
      insert into public.gem_transactions (user_id, amount, reason, order_id, entry_type)
      values (
        v_order.user_id,
        -v_reversed_gems,
        'Reverso de bono por reembolso · ' || v_order.game_name || ' · ' || v_order.product_name,
        v_order.id,
        'reverso'
      )
      on conflict (order_id) where order_id is not null and entry_type = 'reverso' do nothing;

      if not found then
        v_reversed_gems := 0;
      end if;
    end if;
  end if;

  insert into public.notifications (user_id, title, body)
  values (
    v_order.user_id,
    case v_next
      when 'en_proceso' then 'Pedido en proceso'
      when 'completado' then 'Pedido completado'
      when 'reembolsado' then 'Pedido reembolsado'
      when 'cancelado' then 'Pedido cancelado'
      else 'Pedido actualizado'
    end,
    v_order.game_name || ' · ' || v_order.product_name ||
    case
      when v_granted_gems > 0
        then ' — ¡Recibiste +' || v_granted_gems::text || ' Luxz Gemas de bono!'
      else ''
    end ||
    case
      when v_next = 'reembolsado' and v_refund > 0
        then ' — Se reembolsaron ' || to_char(v_refund, 'FM999999990.00') || ' USDT a tu saldo.'
      else ''
    end ||
    case
      when v_refunded_gems > 0
        then ' — Se devolvieron ' || v_refunded_gems::text || ' Luxz Gemas a tu cuenta.'
      else ''
    end ||
    case
      when v_reversed_gems > 0
        then ' — Se revirtieron ' || v_reversed_gems::text || ' Luxz Gemas de bono.'
      else ''
    end ||
    case when v_note is not null then ' ' || v_note else '' end
  );

  insert into public.admin_audit_logs (actor_user_id, action, target_type, target_id, metadata)
  values (
    p_actor_user_id,
    'update_order_' || v_next,
    'order',
    v_order.id,
    jsonb_build_object(
      'previous_status', v_order.status,
      'next_status', v_next,
      'refunded_usdt', v_refund,
      'granted_gems', v_granted_gems,
      'refunded_gems', v_refunded_gems,
      'reversed_gems', v_reversed_gems,
      'note', v_note
    )
  );

  order_id := v_order.id;
  status := v_next;
  refunded_usdt := v_refund;
  already_processed := false;
  return next;
end;
$$;

revoke all on function public.purchase_with_wallet(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.purchase_with_wallet(uuid, text, jsonb) to service_role;

revoke all on function public.create_mercadopago_orders(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.create_mercadopago_orders(uuid, text, text, jsonb) to service_role;

revoke all on function public.redeem_with_gems(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.redeem_with_gems(uuid, text, jsonb) to service_role;

revoke all on function public.admin_update_order_status(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_update_order_status(uuid, uuid, text, text) to service_role;

notify pgrst, 'reload schema';
