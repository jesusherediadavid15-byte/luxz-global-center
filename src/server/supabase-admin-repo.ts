import {
  computeAdminMetricsFromRows,
  normalizeAdminMetrics,
  type AdminMetrics,
  type DepositMetricRow,
  type OrderMetricRow,
  type ProfileMetricRow,
  type WalletTxMetricRow
} from './admin-metrics.ts';
import {
  SupabaseAdminError,
  callSupabaseRpc,
  serviceHeaders,
  supabaseBaseUrl,
  type SupabaseAdminConfig
} from './supabase-http.ts';

export type AdminRole = 'admin' | 'owner';

export type AdminDepositSummary = {
  id: string;
  user_id: string;
  country: string;
  method: string;
  amount_usdt: number | string;
  status: string;
  deposit_code: string | null;
  payment_reference: string | null;
  receipt_path?: string | null;
  created_at: string;
};

export type AdminOrderSummary = {
  id: string;
  user_id: string;
  game_name: string;
  product_name: string;
  status: string;
  total_usdt: number | string;
  sku: string | null;
  player_data: Record<string, string> | null;
  payment_method?: string | null;
  receipt_path?: string | null;
  created_at: string;
};

function mapAdminRpcStatus(message: string, code: unknown, fallback: number): number {
  if (/permisos de administrador/i.test(message)) return 403;
  if (code === '23505' || /no permitida|ya fue revisada|no encontrada|no encontrado/i.test(message)) {
    return 409;
  }
  return fallback;
}

export async function getAdminRole(
  config: SupabaseAdminConfig,
  userId: string,
  fetchImpl: typeof fetch = fetch
): Promise<AdminRole | null> {
  const params = new URLSearchParams({
    user_id: `eq.${userId}`,
    select: 'role',
    limit: '1'
  });

  const response = await fetchImpl(
    `${supabaseBaseUrl(config.url)}/rest/v1/admin_users?${params.toString()}`,
    { method: 'GET', headers: serviceHeaders(config.serviceRoleKey) }
  );

  if (!response.ok) {
    throw new SupabaseAdminError('No se pudo verificar permisos de administrador.', response.status);
  }

  const rows = (await response.json()) as unknown;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const role = (rows[0] as { role?: unknown }).role;
  return role === 'owner' || role === 'admin' ? role : null;
}

export async function listAdminDeposits(
  config: SupabaseAdminConfig,
  limit = 40,
  fetchImpl: typeof fetch = fetch
): Promise<AdminDepositSummary[]> {
  const safeLimit = String(Math.min(100, Math.max(1, limit)));
  const baseUrl = supabaseBaseUrl(config.url);
  const headers = serviceHeaders(config.serviceRoleKey);

  const fullParams = new URLSearchParams({
    select:
      'id,user_id,country,method,amount_usdt,status,deposit_code,payment_reference,receipt_path,created_at',
    order: 'created_at.desc',
    limit: safeLimit
  });
  const response = await fetchImpl(`${baseUrl}/rest/v1/wallet_deposits?${fullParams.toString()}`, {
    method: 'GET',
    headers
  });

  if (response.ok) {
    const rows = (await response.json()) as unknown;
    return Array.isArray(rows) ? (rows as AdminDepositSummary[]) : [];
  }

  const errBody = (await response.json().catch(() => null)) as { code?: unknown } | null;
  if (errBody?.code === '42703' || errBody?.code === 'PGRST204') {
    const baseParams = new URLSearchParams({
      select: 'id,user_id,country,method,amount_usdt,status,deposit_code,payment_reference,created_at',
      order: 'created_at.desc',
      limit: safeLimit
    });
    const fallback = await fetchImpl(
      `${baseUrl}/rest/v1/wallet_deposits?${baseParams.toString()}`,
      { method: 'GET', headers }
    );
    if (fallback.ok) {
      const rows = (await fallback.json()) as unknown;
      return Array.isArray(rows) ? (rows as AdminDepositSummary[]) : [];
    }
  }

  throw new SupabaseAdminError('No se pudieron listar los depósitos.', response.status);
}

export async function listAdminOrders(
  config: SupabaseAdminConfig,
  limit = 40,
  fetchImpl: typeof fetch = fetch
): Promise<AdminOrderSummary[]> {
  const safeLimit = String(Math.min(100, Math.max(1, limit)));
  const baseUrl = supabaseBaseUrl(config.url);
  const headers = serviceHeaders(config.serviceRoleKey);

  const fullParams = new URLSearchParams({
    select:
      'id,user_id,game_name,product_name,status,total_usdt,sku,player_data,payment_method,receipt_path,created_at',
    order: 'created_at.desc',
    limit: safeLimit
  });
  const response = await fetchImpl(`${baseUrl}/rest/v1/orders?${fullParams.toString()}`, {
    method: 'GET',
    headers
  });

  if (response.ok) {
    const rows = (await response.json()) as unknown;
    return Array.isArray(rows) ? (rows as AdminOrderSummary[]) : [];
  }

  const errBody = (await response.json().catch(() => null)) as { code?: unknown } | null;
  if (errBody?.code === '42703' || errBody?.code === 'PGRST204') {
    const baseParams = new URLSearchParams({
      select: 'id,user_id,game_name,product_name,status,total_usdt,sku,player_data,created_at',
      order: 'created_at.desc',
      limit: safeLimit
    });
    const fallback = await fetchImpl(`${baseUrl}/rest/v1/orders?${baseParams.toString()}`, {
      method: 'GET',
      headers
    });
    if (fallback.ok) {
      const rows = (await fallback.json()) as unknown;
      return Array.isArray(rows) ? (rows as AdminOrderSummary[]) : [];
    }
  }

  throw new SupabaseAdminError('No se pudieron listar los pedidos.', response.status);
}

export async function reviewAdminDeposit(
  config: SupabaseAdminConfig,
  input: {
    actorUserId: string;
    depositId: string;
    decision: 'aprobado' | 'rechazado';
    reference?: string | null;
  },
  fetchImpl: typeof fetch = fetch
): Promise<{
  deposit_id: string;
  status: string;
  amount_usdt: number | string;
  already_processed: boolean;
}> {
  return callSupabaseRpc(
    config,
    'admin_review_wallet_deposit',
    {
      p_actor_user_id: input.actorUserId,
      p_deposit_id: input.depositId,
      p_decision: input.decision,
      p_reference: input.reference ?? null
    },
    {
      defaultError: 'No se pudo revisar el depósito.',
      unexpectedRowError: 'Respuesta inesperada del servidor administrativo.',
      mapErrorStatus: mapAdminRpcStatus
    },
    fetchImpl
  );
}

export async function updateAdminOrderStatus(
  config: SupabaseAdminConfig,
  input: {
    actorUserId: string;
    orderId: string;
    nextStatus: 'pago_verificado' | 'en_proceso' | 'completado' | 'cancelado' | 'reembolsado';
    note?: string | null;
  },
  fetchImpl: typeof fetch = fetch
): Promise<{
  order_id: string;
  status: string;
  refunded_usdt: number | string;
  already_processed: boolean;
}> {
  return callSupabaseRpc(
    config,
    'admin_update_order_status',
    {
      p_actor_user_id: input.actorUserId,
      p_order_id: input.orderId,
      p_next_status: input.nextStatus,
      p_note: input.note ?? null
    },
    {
      defaultError: 'No se pudo actualizar el pedido.',
      unexpectedRowError: 'Respuesta inesperada del servidor administrativo.',
      mapErrorStatus: mapAdminRpcStatus
    },
    fetchImpl
  );
}

async function fetchAdminTableRows<T>(
  config: SupabaseAdminConfig,
  path: string,
  fetchImpl: typeof fetch
): Promise<T[]> {
  const response = await fetchImpl(`${supabaseBaseUrl(config.url)}${path}`, {
    method: 'GET',
    headers: serviceHeaders(config.serviceRoleKey)
  });
  if (!response.ok) return [];
  const rows = (await response.json()) as unknown;
  return Array.isArray(rows) ? (rows as T[]) : [];
}

/**
 * Uses the scalable SQL RPC when installed, falling back safely to REST aggregation.
 */
export async function fetchAdminMetrics(
  config: SupabaseAdminConfig,
  actorUserId: string,
  fetchImpl: typeof fetch = fetch
): Promise<AdminMetrics> {
  try {
    const rpcRes = await fetchImpl(
      `${supabaseBaseUrl(config.url)}/rest/v1/rpc/admin_get_dashboard_metrics`,
      {
        method: 'POST',
        headers: serviceHeaders(config.serviceRoleKey),
        body: JSON.stringify({ p_actor_user_id: actorUserId })
      }
    );
    if (rpcRes.ok) {
      const normalized = normalizeAdminMetrics(await rpcRes.json());
      if (normalized) return normalized;
    }
  } catch {
    // Fall back to row aggregation below when RPC is unavailable.
  }

  const [profiles, transactions, deposits, orders] = await Promise.all([
    fetchAdminTableRows<ProfileMetricRow>(
      config,
      '/rest/v1/profiles?select=id,username,created_at&limit=1000',
      fetchImpl
    ),
    fetchAdminTableRows<WalletTxMetricRow>(
      config,
      '/rest/v1/wallet_transactions?select=user_id,amount_usdt,created_at&limit=5000',
      fetchImpl
    ),
    fetchAdminTableRows<DepositMetricRow>(
      config,
      '/rest/v1/wallet_deposits?select=status,amount_usdt&limit=2000',
      fetchImpl
    ),
    fetchAdminTableRows<OrderMetricRow>(
      config,
      '/rest/v1/orders?select=user_id,status,total_usdt,created_at&limit=2000',
      fetchImpl
    )
  ]);

  return computeAdminMetricsFromRows({ profiles, transactions, deposits, orders });
}
