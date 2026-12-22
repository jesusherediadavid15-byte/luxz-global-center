import {
  extractBearerToken,
  validateRequestOrigin,
  type HeaderMap
} from './origin-guard.ts';
import { buildRateLimitKey, checkRateLimit } from './rate-limiter.ts';
import { createRedisClientFromEnv, type RedisClient } from './redis-client.ts';
import {
  SupabaseAdminError,
  fetchAdminMetrics,
  getAdminRole,
  listAdminDeposits,
  listAdminOrders,
  reviewAdminDeposit,
  updateAdminOrderStatus,
  verifySupabaseUserToken,
  type SupabaseAdminConfig
} from './supabase-admin-service.ts';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_DEPOSIT_DECISIONS = new Set(['aprobado', 'rechazado']);
const ALLOWED_ORDER_STATUSES = new Set([
  'pago_verificado',
  'en_proceso',
  'completado',
  'cancelado',
  'reembolsado'
]);
const MAX_NOTE_LENGTH = 200;

export type AdminRequest = {
  httpMethod: string;
  headers: HeaderMap;
  body?: string | null;
};

export type AdminResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
};

export type AdminEnv = {
  supabase: SupabaseAdminConfig | null;
  originEnv?: Record<string, string | undefined>;
  redis?: RedisClient | null;
};

export type AdminDeps = {
  verifyUserToken: typeof verifySupabaseUserToken;
  getRole: typeof getAdminRole;
  getMetrics: typeof fetchAdminMetrics;
  listDeposits: typeof listAdminDeposits;
  listOrders: typeof listAdminOrders;
  reviewDeposit: typeof reviewAdminDeposit;
  updateOrder: typeof updateAdminOrderStatus;
  rateLimit?: typeof checkRateLimit;
};

const defaultDeps: AdminDeps = {
  verifyUserToken: verifySupabaseUserToken,
  getRole: getAdminRole,
  getMetrics: fetchAdminMetrics,
  listDeposits: listAdminDeposits,
  listOrders: listAdminOrders,
  reviewDeposit: reviewAdminDeposit,
  updateOrder: updateAdminOrderStatus
};

const RESPONSE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function respond(statusCode: number, payload: unknown): AdminResponse {
  return {
    statusCode,
    headers: RESPONSE_HEADERS,
    body: JSON.stringify(payload)
  };
}

function cleanOptionalText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, MAX_NOTE_LENGTH);
  return trimmed.length > 0 ? trimmed : null;
}

export function readAdminEnv(env: Record<string, string | undefined>): AdminEnv {
  const url = env.SUPABASE_URL?.trim() ?? '';
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';

  return {
    supabase: url && publishableKey && serviceRoleKey ? { url, publishableKey, serviceRoleKey } : null,
    originEnv: {
      URL: env.URL,
      DEPLOY_PRIME_URL: env.DEPLOY_PRIME_URL,
      SITE_URL: env.SITE_URL,
      ALLOWED_ORIGINS: env.ALLOWED_ORIGINS
    },
    redis: createRedisClientFromEnv(env)
  };
}

export async function handleAdminRequest(
  request: AdminRequest,
  env: AdminEnv,
  deps: AdminDeps = defaultDeps
): Promise<AdminResponse> {
  if (request.httpMethod !== 'GET' && request.httpMethod !== 'POST') {
    return respond(405, { error: 'Método no permitido.' });
  }

  const originCheck = validateRequestOrigin(request.headers, env.originEnv);
  if (!originCheck.allowed) {
    return respond(403, { error: originCheck.reason ?? 'Origen no permitido.' });
  }

  if (!env.supabase) {
    return respond(503, { error: 'El panel administrativo no está configurado en el servidor.' });
  }

  const accessToken = extractBearerToken(request.headers);
  if (!accessToken) {
    return respond(401, { error: 'Debes iniciar sesión.' });
  }

  try {
    const user = await deps.verifyUserToken(env.supabase, accessToken);
    if (!user) {
      return respond(401, { error: 'Tu sesión expiró. Inicia sesión nuevamente.' });
    }

    const role = await deps.getRole(env.supabase, user.id);
    if (!role) {
      return respond(403, { error: 'No tienes permisos de administrador.' });
    }

    if (request.httpMethod === 'GET') {
      const [metrics, deposits, orders] = await Promise.all([
        deps.getMetrics(env.supabase, user.id),
        deps.listDeposits(env.supabase, 40),
        deps.listOrders(env.supabase, 40)
      ]);
      return respond(200, { role, metrics, deposits, orders });
    }

    const rateLimiter = deps.rateLimit ?? checkRateLimit;
    const rl = await rateLimiter(buildRateLimitKey('admin-ops', request.headers, user.id), {
      limit: 30,
      windowSeconds: 60,
      redis: env.redis
    });
    if (!rl.allowed) {
      return {
        statusCode: 429,
        headers: { ...RESPONSE_HEADERS, 'Retry-After': String(rl.retryAfterSeconds) },
        body: JSON.stringify({
          error: `Demasiadas operaciones seguidas. Espera ${rl.retryAfterSeconds} segundos.`
        })
      };
    }

    let parsed: Record<string, unknown>;
    try {
      const raw = JSON.parse(request.body ?? '{}') as unknown;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return respond(400, { error: 'Solicitud inválida.' });
      }
      parsed = raw as Record<string, unknown>;
    } catch {
      return respond(400, { error: 'JSON inválido.' });
    }

    if (parsed.action === 'review_deposit') {
      const depositId = typeof parsed.depositId === 'string' ? parsed.depositId.trim() : '';
      const decision = typeof parsed.decision === 'string' ? parsed.decision.trim() : '';
      if (!UUID_PATTERN.test(depositId)) {
        return respond(400, { error: 'ID de depósito inválido.' });
      }
      if (!ALLOWED_DEPOSIT_DECISIONS.has(decision)) {
        return respond(400, { error: 'Decisión inválida.' });
      }
      const result = await deps.reviewDeposit(env.supabase, {
        actorUserId: user.id,
        depositId,
        decision: decision as 'aprobado' | 'rechazado',
        reference: cleanOptionalText(parsed.reference)
      });
      return respond(200, {
        ok: true,
        status: result.status,
        depositId: result.deposit_id,
        amountUsdt: Number(Number(result.amount_usdt).toFixed(2)),
        alreadyProcessed: Boolean(result.already_processed),
        message: result.already_processed
          ? 'Ese depósito ya tenía ese estado.'
          : decision === 'aprobado'
            ? 'Depósito aprobado y saldo acreditado.'
            : 'Depósito rechazado y usuario notificado.'
      });
    }

    if (parsed.action === 'update_order') {
      const orderId = typeof parsed.orderId === 'string' ? parsed.orderId.trim() : '';
      const status = typeof parsed.status === 'string' ? parsed.status.trim() : '';
      if (!UUID_PATTERN.test(orderId)) {
        return respond(400, { error: 'ID de pedido inválido.' });
      }
      if (!ALLOWED_ORDER_STATUSES.has(status)) {
        return respond(400, { error: 'Estado de pedido inválido.' });
      }
      const result = await deps.updateOrder(env.supabase, {
        actorUserId: user.id,
        orderId,
        nextStatus: status as
          | 'pago_verificado'
          | 'en_proceso'
          | 'completado'
          | 'cancelado'
          | 'reembolsado',
        note: cleanOptionalText(parsed.note)
      });
      const refunded = Number(Number(result.refunded_usdt).toFixed(2));
      return respond(200, {
        ok: true,
        status: result.status,
        orderId: result.order_id,
        refundedUsdt: refunded,
        alreadyProcessed: Boolean(result.already_processed),
        message: result.already_processed
          ? 'El pedido ya tenía ese estado.'
          : status === 'reembolsado' && refunded > 0
            ? `Pedido reembolsado (${refunded.toFixed(2)} USDT acreditados al saldo).`
            : `Pedido actualizado a ${status}.`
      });
    }

    return respond(400, { error: 'Acción administrativa no reconocida.' });
  } catch (error) {
    if (error instanceof SupabaseAdminError) {
      if (error.status === 403 || error.status === 409) {
        return respond(error.status, { error: error.message });
      }
    }
    return respond(502, { error: 'No se pudo completar la operación administrativa.' });
  }
}
