-- Incremental migration: Mercado Pago admin-managed CVU/Alias/Titular & private transaction receipts
-- Run ONCE in Supabase > SQL Editor after ADMIN_OPERATIONS_MIGRATION.sql and WALLET_PURCHASE_MIGRATION.sql.
--
-- SECURITY:
-- - payment_settings is readable publicly (so buyers see official CVU/Alias/Titular) and writable ONLY via service_role.
-- - payment-receipts Storage bucket is PRIVATE (public = false). Only server (service_role) uploads files
--   and issues temporary signed URLs to authenticated owners/admins/owners.
-- - Uploading a receipt NEVER approves a deposit or marks an order as paid.

create table if not exists public.payment_settings (
  id text primary key default 'default' check (id = 'default'),
  mp_cvu text check (mp_cvu is null or mp_cvu ~ '^[0-9]{22}$'),
  mp_alias text check (mp_alias is null or char_length(trim(mp_alias)) between 3 and 60),
  mp_holder text check (mp_holder is null or char_length(trim(mp_holder)) between 2 and 80),
  mp_note text check (mp_note is null or char_length(trim(mp_note)) <= 240),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.payment_settings (id)
values ('default')
on conflict (id) do nothing;

alter table public.payment_settings enable row level security;

grant select on public.payment_settings to anon, authenticated;

drop policy if exists "payment_settings_public_read" on public.payment_settings;
create policy "payment_settings_public_read"
  on public.payment_settings
  for select
  to anon, authenticated
  using (true);

-- Intentionally NO insert/update/delete policies for anon/authenticated on payment_settings.

alter table public.wallet_deposits
  add column if not exists receipt_path text check (receipt_path is null or char_length(trim(receipt_path)) <= 300),
  add column if not exists receipt_uploaded_at timestamptz;

alter table public.orders
  add column if not exists payment_method text not null default 'Saldo LGC',
  add column if not exists receipt_path text check (receipt_path is null or char_length(trim(receipt_path)) <= 300),
  add column if not exists receipt_uploaded_at timestamptz,
  add column if not exists idempotency_key text check (idempotency_key is null or char_length(idempotency_key) between 16 and 80);

create index if not exists orders_user_idempotency_idx
  on public.orders (user_id, idempotency_key)
  where idempotency_key is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment-receipts',
  'payment-receipts',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Intentionally NO browser policies on storage.objects for payment-receipts (private bucket).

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
      idempotency_key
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
      v_key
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

revoke all on function public.create_mercadopago_orders(uuid, text, text, jsonb) from public;
revoke all on function public.create_mercadopago_orders(uuid, text, text, jsonb) from anon;
revoke all on function public.create_mercadopago_orders(uuid, text, text, jsonb) from authenticated;
grant execute on function public.create_mercadopago_orders(uuid, text, text, jsonb) to service_role;

notify pgrst, 'reload schema';
