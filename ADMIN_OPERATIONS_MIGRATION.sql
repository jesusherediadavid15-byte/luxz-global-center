-- LUXZ GLOBAL CENTER — panel de administración, auditoría y reembolsos atómicos
-- NUEVA migración incremental: no modifica ni reemplaza migraciones previas.
-- Ejecutar UNA SOLA VEZ en Supabase > SQL Editor después de las migraciones del monedero.
--
-- SEGURIDAD:
-- - Ningún usuario puede auto-asignarse rol de administrador desde el navegador.
-- - Todas las acciones administrativas pasan por service_role y quedan en admin_audit_logs.
-- - Los reembolsos son atómicos e idempotentes (no pueden acreditar dos veces un pedido).

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('admin', 'owner')),
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

drop policy if exists "admin users read self" on public.admin_users;
create policy "admin users read self" on public.admin_users
  for select to authenticated using (auth.uid() = user_id);

-- Sin políticas de INSERT/UPDATE/DELETE: solo el dueño desde SQL Editor o service_role.

create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null references auth.users(id),
  action text not null,
  target_type text not null,
  target_id uuid not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.admin_audit_logs enable row level security;
-- Sin políticas para navegador: solo service_role puede leer/escribir auditoría.

create or replace function public.admin_review_wallet_deposit(
  p_actor_user_id uuid,
  p_deposit_id uuid,
  p_decision text,
  p_reference text default null
)
returns table (
  deposit_id uuid,
  status text,
  amount_usdt numeric,
  already_processed boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deposit public.wallet_deposits%rowtype;
  v_decision text := btrim(coalesce(p_decision, ''));
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
begin
  if not exists (select 1 from public.admin_users where user_id = p_actor_user_id) then
    raise exception 'No tienes permisos de administrador.';
  end if;

  if v_decision not in ('aprobado', 'rechazado') then
    raise exception 'Decisión administrativa inválida.';
  end if;

  select *
    into v_deposit
    from public.wallet_deposits
   where id = p_deposit_id
     for update;

  if not found then
    raise exception 'Solicitud de depósito no encontrada.';
  end if;

  if v_deposit.status = v_decision then
    deposit_id := v_deposit.id;
    status := v_deposit.status;
    amount_usdt := v_deposit.amount_usdt;
    already_processed := true;
    return next;
    return;
  end if;

  if v_deposit.status <> 'pendiente' then
    raise exception 'Esta solicitud ya fue revisada con otro estado.';
  end if;

  update public.wallet_deposits
     set status = v_decision,
         reviewed_at = now(),
         payment_reference = coalesce(v_ref, payment_reference)
   where id = v_deposit.id;

  if v_decision = 'aprobado' then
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
      'Depósito aprobado (' || v_deposit.method || ') · ' || coalesce(v_deposit.deposit_code, v_deposit.id::text),
      v_deposit.id
    );

    insert into public.notifications (user_id, title, body)
    values (
      v_deposit.user_id,
      'Depósito aprobado',
      'Acreditamos ' || to_char(v_deposit.amount_usdt, 'FM999999990.00') ||
      ' USDT en tu monedero (' || v_deposit.method || ').'
    );
  else
    insert into public.notifications (user_id, title, body)
    values (
      v_deposit.user_id,
      'Depósito rechazado',
      'No pudimos confirmar tu solicitud de ' || to_char(v_deposit.amount_usdt, 'FM999999990.00') ||
      ' USDT (' || v_deposit.method || ').' ||
      case when v_ref is not null then ' Motivo: ' || v_ref else '' end
    );
  end if;

  insert into public.admin_audit_logs (actor_user_id, action, target_type, target_id, metadata)
  values (
    p_actor_user_id,
    'review_deposit_' || v_decision,
    'wallet_deposit',
    v_deposit.id,
    jsonb_build_object(
      'method', v_deposit.method,
      'amount_usdt', v_deposit.amount_usdt,
      'reference', v_ref
    )
  );

  deposit_id := v_deposit.id;
  status := v_decision;
  amount_usdt := v_deposit.amount_usdt;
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
    (v_order.status = 'en_proceso' and v_next in ('completado', 'reembolsado'))
  );

  if not v_allowed then
    raise exception 'Transición de estado no permitida desde % hacia %.', v_order.status, v_next;
  end if;

  update public.orders
     set status = v_next
   where id = v_order.id;

  if v_next = 'reembolsado' and v_order.total_usdt > 0 then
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
      when v_next = 'reembolsado' and v_refund > 0
        then ' — Se reembolsaron ' || to_char(v_refund, 'FM999999990.00') || ' USDT a tu saldo.'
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

revoke all on function public.admin_review_wallet_deposit(uuid, uuid, text, text) from public;
revoke all on function public.admin_review_wallet_deposit(uuid, uuid, text, text) from anon;
revoke all on function public.admin_review_wallet_deposit(uuid, uuid, text, text) from authenticated;
grant execute on function public.admin_review_wallet_deposit(uuid, uuid, text, text) to service_role;

revoke all on function public.admin_update_order_status(uuid, uuid, text, text) from public;
revoke all on function public.admin_update_order_status(uuid, uuid, text, text) from anon;
revoke all on function public.admin_update_order_status(uuid, uuid, text, text) from authenticated;
grant execute on function public.admin_update_order_status(uuid, uuid, text, text) to service_role;

notify pgrst, 'reload schema';

-- Para darte acceso de administrador UNA VEZ en Supabase > SQL Editor, reemplaza el correo:
-- insert into public.admin_users (user_id, role)
-- select id, 'owner' from auth.users where email = 'tu@correo.com'
-- on conflict (user_id) do nothing;
