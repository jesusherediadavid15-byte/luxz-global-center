-- LUXZ GLOBAL CENTER — métricas agregadas para el Dashboard Admin
-- NUEVA migración incremental: no modifica ni reemplaza migraciones previas.
-- Ejecutar UNA SOLA VEZ en Supabase > SQL Editor después de ADMIN_OPERATIONS_MIGRATION.sql.
--
-- SEGURIDAD:
-- - Solo ejecutable por service_role desde el servidor.
-- - Verifica explícitamente que p_actor_user_id pertenezca a public.admin_users.

create or replace function public.admin_get_dashboard_metrics(
  p_actor_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sales jsonb;
  v_deposits jsonb;
  v_total_users integer := 0;
  v_total_balance numeric(14,2) := 0;
  v_positive_users integer := 0;
  v_user_rows jsonb;
begin
  if not exists (select 1 from public.admin_users where user_id = p_actor_user_id) then
    raise exception 'No tienes permisos de administrador.';
  end if;

  select jsonb_build_object(
    'totalOrders', count(*),
    'pendingOrders', count(*) filter (where status = 'pendiente'),
    'verifiedOrders', count(*) filter (where status = 'pago_verificado'),
    'processingOrders', count(*) filter (where status = 'en_proceso'),
    'completedOrders', count(*) filter (where status = 'completado'),
    'refundedOrders', count(*) filter (where status = 'reembolsado'),
    'canceledOrders', count(*) filter (where status = 'cancelado'),
    'verifiedSalesUsdt', coalesce(round(sum(total_usdt) filter (where status in ('pago_verificado','en_proceso','completado')), 2), 0),
    'completedSalesUsdt', coalesce(round(sum(total_usdt) filter (where status = 'completado'), 2), 0),
    'refundedUsdt', coalesce(round(sum(total_usdt) filter (where status = 'reembolsado'), 2), 0)
  )
  into v_sales
  from public.orders;

  select jsonb_build_object(
    'totalDeposits', count(*),
    'pendingCount', count(*) filter (where status = 'pendiente'),
    'pendingUsdt', coalesce(round(sum(amount_usdt) filter (where status = 'pendiente'), 2), 0),
    'approvedCount', count(*) filter (where status = 'aprobado'),
    'approvedUsdt', coalesce(round(sum(amount_usdt) filter (where status = 'aprobado'), 2), 0),
    'rejectedCount', count(*) filter (where status = 'rechazado')
  )
  into v_deposits
  from public.wallet_deposits;

  with all_users as (
    select id as user_id, username, created_at from public.profiles
    union all
    select distinct user_id, null::text, min(created_at)
    from public.wallet_transactions
    where user_id not in (select id from public.profiles)
    group by user_id
    union all
    select distinct user_id, null::text, min(created_at)
    from public.orders
    where user_id not in (select id from public.profiles)
      and user_id not in (select user_id from public.wallet_transactions)
    group by user_id
  ),
  balances as (
    select user_id, coalesce(round(sum(amount_usdt), 2), 0) as balance_usdt
    from public.wallet_transactions
    group by user_id
  ),
  order_stats as (
    select
      user_id,
      count(*) filter (where status in ('pago_verificado','en_proceso','completado')) as orders_count,
      coalesce(round(sum(total_usdt) filter (where status in ('pago_verificado','en_proceso','completado')), 2), 0) as spent_usdt
    from public.orders
    group by user_id
  ),
  combined as (
    select
      u.user_id,
      u.username,
      u.created_at,
      coalesce(b.balance_usdt, 0) as balance_usdt,
      coalesce(o.orders_count, 0) as orders_count,
      coalesce(o.spent_usdt, 0) as spent_usdt
    from all_users u
    left join balances b on b.user_id = u.user_id
    left join order_stats o on o.user_id = u.user_id
  )
  select
    count(*),
    coalesce(round(sum(balance_usdt), 2), 0),
    count(*) filter (where balance_usdt > 0),
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', c.user_id,
            'username', c.username,
            'balanceUsdt', c.balance_usdt,
            'ordersCount', c.orders_count,
            'spentUsdt', c.spent_usdt,
            'createdAt', c.created_at
          )
          order by c.balance_usdt desc, c.spent_usdt desc, c.created_at desc
        )
        from (select * from combined order by balance_usdt desc, spent_usdt desc, created_at desc limit 30) c
      ),
      '[]'::jsonb
    )
  into v_total_users, v_total_balance, v_positive_users, v_user_rows
  from combined;

  return jsonb_build_object(
    'sales', v_sales,
    'deposits', v_deposits,
    'users', jsonb_build_object(
      'total', v_total_users,
      'positiveBalanceCount', v_positive_users,
      'totalBalanceUsdt', v_total_balance,
      'rows', v_user_rows
    )
  );
end;
$$;

revoke all on function public.admin_get_dashboard_metrics(uuid) from public;
revoke all on function public.admin_get_dashboard_metrics(uuid) from anon;
revoke all on function public.admin_get_dashboard_metrics(uuid) from authenticated;
grant execute on function public.admin_get_dashboard_metrics(uuid) to service_role;

notify pgrst, 'reload schema';
