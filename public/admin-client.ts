import { API_ENDPOINTS } from './api-endpoints';

export type AdminDepositItem = {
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

export type AdminOrderItem = {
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

export type AdminUserRow = {
  id: string;
  username: string | null;
  balanceUsdt: number;
  ordersCount: number;
  spentUsdt: number;
  createdAt: string | null;
};

export type AdminMetricsPayload = {
  sales: {
    totalOrders: number;
    pendingOrders: number;
    verifiedOrders: number;
    processingOrders: number;
    completedOrders: number;
    refundedOrders: number;
    canceledOrders: number;
    verifiedSalesUsdt: number;
    completedSalesUsdt: number;
    refundedUsdt: number;
  };
  deposits: {
    totalDeposits: number;
    pendingCount: number;
    pendingUsdt: number;
    approvedCount: number;
    approvedUsdt: number;
    rejectedCount: number;
  };
  users: {
    total: number;
    positiveBalanceCount: number;
    totalBalanceUsdt: number;
    rows: AdminUserRow[];
  };
};

export type AdminDashboardResult =
  | {
      ok: true;
      role: 'admin' | 'owner';
      metrics: AdminMetricsPayload | null;
      deposits: AdminDepositItem[];
      orders: AdminOrderItem[];
    }
  | { ok: false; message: string };

export type AdminActionPayload =
  | { action: 'review_deposit'; depositId: string; decision: 'aprobado' | 'rechazado'; reference?: string }
  | {
      action: 'update_order';
      orderId: string;
      status: 'pago_verificado' | 'en_proceso' | 'completado' | 'cancelado' | 'reembolsado';
      note?: string;
    };

export type AdminActionResult = {
  ok: boolean;
  message: string;
};

async function readJsonSafe(response: Response): Promise<Record<string, unknown> | null> {
  if (!response.headers.get('content-type')?.includes('application/json')) {
    return null;
  }
  try {
    const parsed = await response.json();
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function fetchAdminDashboard(
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<AdminDashboardResult> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión.' };

  let response: Response;
  try {
    response = await fetchImpl(API_ENDPOINTS.adminOps, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store'
    });
  } catch {
    return { ok: false, message: 'No se pudo conectar con el panel administrativo.' };
  }

  const body = await readJsonSafe(response);
  if (!body) {
    return { ok: false, message: 'El panel admin requiere ejecutar el Worker de Cloudflare (npm run dev:cloudflare) o estar desplegado en Cloudflare.' };
  }

  if (!response.ok) {
    const err = typeof body.error === 'string' ? body.error : 'No se pudo cargar el panel admin.';
    return { ok: false, message: err };
  }

  return {
    ok: true,
    role: body.role === 'owner' ? 'owner' : 'admin',
    metrics:
      body.metrics && typeof body.metrics === 'object'
        ? (body.metrics as AdminMetricsPayload)
        : null,
    deposits: Array.isArray(body.deposits) ? (body.deposits as AdminDepositItem[]) : [],
    orders: Array.isArray(body.orders) ? (body.orders as AdminOrderItem[]) : []
  };
}

export async function submitAdminAction(
  accessToken: string,
  payload: AdminActionPayload,
  fetchImpl: typeof fetch = fetch
): Promise<AdminActionResult> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión.' };

  let response: Response;
  try {
    response = await fetchImpl(API_ENDPOINTS.adminOps, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify(payload)
    });
  } catch {
    return { ok: false, message: 'No se pudo conectar con el servidor.' };
  }

  const body = await readJsonSafe(response);
  if (!body) {
    return { ok: false, message: 'La operación admin requiere ejecutar el Worker de Cloudflare (npm run dev:cloudflare) o estar desplegado en Cloudflare.' };
  }

  if (!response.ok) {
    return {
      ok: false,
      message: typeof body.error === 'string' ? body.error : 'No se pudo completar la acción.'
    };
  }

  return {
    ok: true,
    message: typeof body.message === 'string' ? body.message : 'Operación completada.'
  };
}
