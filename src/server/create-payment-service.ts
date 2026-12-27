import {
  CentralOneUpstreamError,
  fetchCachedCentralOneCatalog,
  resolveMarginPercent,
  transformCentralOneCatalog
} from './centralone-catalog-service.ts';
import { CENTRALONE_STORE_MAP, mergeStoreMappings, type StoreSkuMapping } from './centralone-store-map.ts';
import { getCachedGemsSnapshot } from './gems-service.ts';
import { listDynamicCatalog } from './supabase-catalog-repo.ts';
import {
  extractBearerToken,
  validateRequestOrigin,
  type HeaderMap
} from './origin-guard.ts';
import { buildRateLimitKey, checkRateLimit } from './rate-limiter.ts';
import { createRedisClientFromEnv, type RedisClient } from './redis-client.ts';
import { validatePlayerDataForGame } from './player-validation.ts';
import {
  SupabaseAdminError,
  executeWalletPurchase,
  verifySupabaseUserToken,
  type PurchaseOrderItemPayload,
  type SupabaseAdminConfig
} from './supabase-admin-service.ts';

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,80}$/;
const MAX_CART_ITEMS = 20;

export type CreatePaymentRequest = {
  httpMethod: string;
  headers: HeaderMap;
  body?: string | null;
};

export type CreatePaymentResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
};

export type CreatePaymentEnv = {
  centralOneApiKey: string | null;
  marginPercent: number;
  supabase: SupabaseAdminConfig | null;
  originEnv?: Record<string, string | undefined>;
  redis?: RedisClient | null;
};

export type CreatePaymentDeps = {
  verifyUserToken: typeof verifySupabaseUserToken;
  fetchCatalog: (apiKey: string, storeMap?: readonly StoreSkuMapping[]) => Promise<unknown>;
  executePurchase: typeof executeWalletPurchase;
  loadDynamicCatalog?: typeof listDynamicCatalog;
  rateLimit?: typeof checkRateLimit;
};

const defaultDeps: CreatePaymentDeps = {
  verifyUserToken: verifySupabaseUserToken,
  fetchCatalog: (apiKey, storeMap) =>
    fetchCachedCentralOneCatalog(apiKey, fetch, undefined, storeMap),
  executePurchase: executeWalletPurchase,
  loadDynamicCatalog: listDynamicCatalog
};

const RESPONSE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function respond(statusCode: number, payload: unknown): CreatePaymentResponse {
  return {
    statusCode,
    headers: RESPONSE_HEADERS,
    body: JSON.stringify(payload)
  };
}

export function readCreatePaymentEnv(env: Record<string, string | undefined>): CreatePaymentEnv {
  const centralOneApiKey = env.CENTRALONE_API_KEY?.trim() ?? '';
  const marginPercent = resolveMarginPercent(env.CENTRALONE_MARGIN_PERCENT);
  const url = env.SUPABASE_URL?.trim() ?? '';
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';

  return {
    centralOneApiKey: centralOneApiKey || null,
    marginPercent,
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

export async function handleCreatePayment(
  request: CreatePaymentRequest,
  env: CreatePaymentEnv,
  deps: CreatePaymentDeps = defaultDeps
): Promise<CreatePaymentResponse> {
  if (request.httpMethod !== 'POST') {
    return respond(405, { error: 'Método no permitido.' });
  }

  const originCheck = validateRequestOrigin(request.headers, env.originEnv);
  if (!originCheck.allowed) {
    return respond(403, { error: originCheck.reason ?? 'Origen no permitido.' });
  }

  if (!env.centralOneApiKey || !env.supabase) {
    return respond(503, {
      error:
        'El pago con saldo aún no está configurado en el servidor (faltan credenciales de Central One o SUPABASE_SERVICE_ROLE_KEY).'
    });
  }

  const accessToken = extractBearerToken(request.headers);
  if (!accessToken) {
    return respond(401, { error: 'Debes iniciar sesión para pagar con tu saldo LGC.' });
  }

  let parsed: Record<string, unknown>;
  try {
    const raw = JSON.parse(request.body ?? '{}') as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return respond(400, { error: 'El cuerpo de la solicitud no es válido.' });
    }
    parsed = raw as Record<string, unknown>;
  } catch {
    return respond(400, { error: 'El cuerpo de la solicitud no es JSON válido.' });
  }

  const idempotencyKey =
    typeof parsed.idempotencyKey === 'string' ? parsed.idempotencyKey.trim() : '';
  if (!IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
    return respond(400, { error: 'Clave de idempotencia inválida.' });
  }

  const rawItems = parsed.items;
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > MAX_CART_ITEMS) {
    return respond(400, {
      error: `El carrito debe tener entre 1 y ${MAX_CART_ITEMS} productos.`
    });
  }

  try {
    const user = await deps.verifyUserToken(env.supabase, accessToken);
    if (!user) {
      return respond(401, { error: 'Tu sesión expiró. Inicia sesión nuevamente.' });
    }

    const rateLimiter = deps.rateLimit ?? checkRateLimit;
    const rl = await rateLimiter(buildRateLimitKey('create-payment', request.headers, user.id), {
      limit: 8,
      windowSeconds: 60,
      redis: env.redis
    });
    if (!rl.allowed) {
      return {
        statusCode: 429,
        headers: { ...RESPONSE_HEADERS, 'Retry-After': String(rl.retryAfterSeconds) },
        body: JSON.stringify({
          error: `Demasiados intentos de compra seguidos. Espera ${rl.retryAfterSeconds} segundos.`
        })
      };
    }

    const [dynamic, gemsSnapshot] = await Promise.all([
      deps.loadDynamicCatalog
        ? deps.loadDynamicCatalog(env.supabase, { includeInactive: false })
        : Promise.resolve({ games: [], items: [] }),
      getCachedGemsSnapshot(env.supabase, env.redis)
    ]);
    const ruleBySku = new Map(gemsSnapshot.rules.map((r) => [r.sku, r]));
    const storeMap = mergeStoreMappings(CENTRALONE_STORE_MAP, dynamic.games, dynamic.items);
    const rawCatalog = await deps.fetchCatalog(env.centralOneApiKey, storeMap);
    const catalog = transformCentralOneCatalog(rawCatalog, {
      marginPercent: env.marginPercent,
      storeMap
    });
    const catalogBySku = new Map(catalog.items.map((item) => [item.sku, item]));

    const orderItems: PurchaseOrderItemPayload[] = [];
    for (const entry of rawItems) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        return respond(400, { error: 'Uno de los productos del carrito no es válido.' });
      }
      const record = entry as Record<string, unknown>;
      const sku = typeof record.sku === 'string' ? record.sku.trim() : '';
      if (!sku) {
        return respond(400, { error: 'Falta el SKU de uno de los productos del carrito.' });
      }

      const catalogItem = catalogBySku.get(sku);
      if (!catalogItem || catalogItem.priceUsdt === null) {
        return respond(409, { error: `El producto ${sku} no está disponible actualmente.` });
      }
      if (!catalogItem.inStock) {
        return respond(409, {
          error: `${catalogItem.gameName} · ${catalogItem.name} no tiene stock en este momento.`
        });
      }

      const playerValidation = validatePlayerDataForGame(
        catalogItem.gameId,
        catalogItem.group,
        record.playerData
      );
      if (!playerValidation.ok) {
        return respond(400, { error: playerValidation.error });
      }

      // Siempre usa el precio y bono calculados por el servidor.
      orderItems.push({
        sku: catalogItem.sku,
        game_name: catalogItem.gameName,
        product_name: catalogItem.name,
        price_usdt: catalogItem.priceUsdt,
        player_data: playerValidation.data,
        bonus_gems: ruleBySku.get(catalogItem.sku)?.bonusGems ?? 0
      });
    }

    const purchase = await deps.executePurchase(env.supabase, {
      userId: user.id,
      idempotencyKey,
      items: orderItems
    });

    const totalUsdt = Number(Number(purchase.total_usdt).toFixed(2));
    const balanceAfter = Number(Number(purchase.balance_after).toFixed(2));

    return respond(200, {
      status: 'pago_verificado',
      purchaseId: purchase.purchase_id,
      totalUsdt,
      itemCount: Number(purchase.item_count),
      balanceAfter,
      alreadyProcessed: Boolean(purchase.already_processed),
      message: purchase.already_processed
        ? `Esta compra ya había sido confirmada (${totalUsdt.toFixed(2)} USDT). Saldo actual: ${balanceAfter.toFixed(2)} USDT.`
        : `Compra confirmada. Se descontaron ${totalUsdt.toFixed(2)} USDT de tu saldo. Saldo restante: ${balanceAfter.toFixed(2)} USDT.`
    });
  } catch (error) {
    if (error instanceof SupabaseAdminError && error.status === 409) {
      return respond(409, { error: error.message });
    }
    if (error instanceof CentralOneUpstreamError) {
      return respond(502, {
        error: 'No se pudo validar precios y stock con Central One. Intenta nuevamente.'
      });
    }
    return respond(502, { error: 'No se pudo procesar la compra con saldo en este momento.' });
  }
}
