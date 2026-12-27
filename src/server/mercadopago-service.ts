import {
  fetchCachedCentralOneCatalog,
  resolveMarginPercent,
  transformCentralOneCatalog
} from './centralone-catalog-service.ts';
import { CENTRALONE_STORE_MAP, mergeStoreMappings, type StoreSkuMapping } from './centralone-store-map.ts';
import { getCachedGemsSnapshot } from './gems-service.ts';
import {
  DEFAULT_MERCADO_PAGO_CONFIG,
  MAX_RECEIPT_IMAGE_BYTES,
  SIGNED_RECEIPT_TTL_SECONDS,
  isValidReceiptPath,
  normalizeAlias,
  normalizeCvu,
  normalizeHolder,
  normalizeNote,
  type MercadoPagoPublicConfig
} from './mercadopago-types.ts';
import {
  extractBearerToken,
  validateRequestOrigin,
  type HeaderMap
} from './origin-guard.ts';
import { validatePlayerDataForGame } from './player-validation.ts';
import { buildRateLimitKey, checkRateLimit } from './rate-limiter.ts';
import { createRedisClientFromEnv, type RedisClient } from './redis-client.ts';
import { createSharedTtlCache } from './shared-cache.ts';
import { detectUploadedImageFormat } from './site-theme-types.ts';
import {
  SupabaseAdminError,
  getAdminRole,
  verifySupabaseUserToken,
  type PurchaseOrderItemPayload,
  type SupabaseAdminConfig
} from './supabase-admin-service.ts';
import { listDynamicCatalog } from './supabase-catalog-repo.ts';
import {
  attachDepositReceipt,
  createSignedReceiptUrl,
  executeMercadoPagoOrder,
  fetchMercadoPagoConfig,
  recordPaymentSettingsAuditLog,
  saveMercadoPagoConfig,
  uploadPaymentReceipt
} from './supabase-mercadopago-repo.ts';

const MP_CONFIG_CACHE_KEY = 'lgc:mp:config:v1';
const MP_CONFIG_CACHE_TTL_MS = 60_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,80}$/;
const MAX_CART_ITEMS = 20;

export type UploadedReceiptFile = {
  name: string;
  type: string;
  bytes: Uint8Array;
};

export type MercadoPagoHttpResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
};

export type MercadoPagoEnv = {
  supabase: SupabaseAdminConfig | null;
  centralOneApiKey: string | null;
  marginPercent: number;
  originEnv?: Record<string, string | undefined>;
  redis?: RedisClient | null;
};

export type PublicMercadoPagoDeps = {
  fetchConfig: typeof fetchMercadoPagoConfig;
};

export type AdminMercadoPagoDeps = {
  verifyUserToken: typeof verifySupabaseUserToken;
  getRole: typeof getAdminRole;
  fetchConfig: typeof fetchMercadoPagoConfig;
  saveConfig: typeof saveMercadoPagoConfig;
  recordAudit: typeof recordPaymentSettingsAuditLog;
  invalidateCache: (redis?: RedisClient | null) => Promise<void>;
  rateLimit?: typeof checkRateLimit;
};

export type ReceiptDeps = {
  verifyUserToken: typeof verifySupabaseUserToken;
  getRole: typeof getAdminRole;
  uploadReceipt: typeof uploadPaymentReceipt;
  createSignedUrl: typeof createSignedReceiptUrl;
  attachDeposit: typeof attachDepositReceipt;
  fetchCatalog: (apiKey: string, storeMap?: readonly StoreSkuMapping[]) => Promise<unknown>;
  loadDynamicCatalog?: typeof listDynamicCatalog;
  executeOrder: typeof executeMercadoPagoOrder;
  rateLimit?: typeof checkRateLimit;
};

const defaultConfigCache = createSharedTtlCache<MercadoPagoPublicConfig>({
  key: MP_CONFIG_CACHE_KEY,
  ttlMs: MP_CONFIG_CACHE_TTL_MS
});

export function clearMercadoPagoConfigCache(): void {
  defaultConfigCache.clear();
}

export async function invalidateMercadoPagoConfigCache(
  redis: RedisClient | null = createRedisClientFromEnv()
): Promise<void> {
  defaultConfigCache.clear();
  if (redis?.del) {
    try {
      await redis.del(MP_CONFIG_CACHE_KEY);
    } catch {
      // Best-effort cache invalidation.
    }
  }
}

const NO_STORE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function respond(
  statusCode: number,
  payload: unknown,
  headers: Record<string, string> = NO_STORE_HEADERS
): MercadoPagoHttpResponse {
  return { statusCode, headers, body: JSON.stringify(payload) };
}

export function readMercadoPagoEnv(env: Record<string, string | undefined>): MercadoPagoEnv {
  const url = env.SUPABASE_URL?.trim() ?? '';
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';
  const centralOneApiKey = env.CENTRALONE_API_KEY?.trim() ?? '';

  return {
    supabase:
      url && publishableKey && serviceRoleKey ? { url, publishableKey, serviceRoleKey } : null,
    centralOneApiKey: centralOneApiKey || null,
    marginPercent: resolveMarginPercent(env.CENTRALONE_MARGIN_PERCENT),
    originEnv: {
      URL: env.URL,
      DEPLOY_PRIME_URL: env.DEPLOY_PRIME_URL,
      SITE_URL: env.SITE_URL,
      ALLOWED_ORIGINS: env.ALLOWED_ORIGINS
    },
    redis: createRedisClientFromEnv(env)
  };
}

const defaultPublicDeps: PublicMercadoPagoDeps = {
  fetchConfig: fetchMercadoPagoConfig
};

const defaultAdminDeps: AdminMercadoPagoDeps = {
  verifyUserToken: verifySupabaseUserToken,
  getRole: getAdminRole,
  fetchConfig: fetchMercadoPagoConfig,
  saveConfig: saveMercadoPagoConfig,
  recordAudit: recordPaymentSettingsAuditLog,
  invalidateCache: invalidateMercadoPagoConfigCache
};

const defaultReceiptDeps: ReceiptDeps = {
  verifyUserToken: verifySupabaseUserToken,
  getRole: getAdminRole,
  uploadReceipt: uploadPaymentReceipt,
  createSignedUrl: createSignedReceiptUrl,
  attachDeposit: attachDepositReceipt,
  fetchCatalog: (apiKey, storeMap) =>
    fetchCachedCentralOneCatalog(apiKey, fetch, undefined, storeMap),
  loadDynamicCatalog: listDynamicCatalog,
  executeOrder: executeMercadoPagoOrder
};

export async function handlePublicMercadoPagoConfig(
  request: { httpMethod: string },
  env: MercadoPagoEnv,
  deps: PublicMercadoPagoDeps = defaultPublicDeps
): Promise<MercadoPagoHttpResponse> {
  if (request.httpMethod !== 'GET') {
    return respond(405, { error: 'Método no permitido' }, { ...NO_STORE_HEADERS, Allow: 'GET' });
  }

  if (!env.supabase) {
    return respond(200, { ...DEFAULT_MERCADO_PAGO_CONFIG });
  }

  try {
    const config = await defaultConfigCache.getOrLoad(
      () => deps.fetchConfig(env.supabase as SupabaseAdminConfig, { throwIfMissing: false }),
      env.redis
    );
    return respond(200, config, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=60, s-maxage=60'
    });
  } catch {
    return respond(502, { error: 'No se pudo cargar la configuración de Mercado Pago.' });
  }
}

export async function handleAdminMercadoPagoRequest(
  request: { httpMethod: string; headers: HeaderMap; body?: string | null },
  env: MercadoPagoEnv,
  deps: AdminMercadoPagoDeps = defaultAdminDeps
): Promise<MercadoPagoHttpResponse> {
  if (request.httpMethod !== 'GET' && request.httpMethod !== 'POST') {
    return respond(
      405,
      { error: 'Método no permitido.' },
      { ...NO_STORE_HEADERS, Allow: 'GET, POST' }
    );
  }

  const originCheck = validateRequestOrigin(request.headers, env.originEnv);
  if (!originCheck.allowed) {
    return respond(403, { error: originCheck.reason ?? 'Origen no permitido.' });
  }

  if (!env.supabase) {
    return respond(503, { error: 'Mercado Pago no está configurado en el servidor.' });
  }

  const accessToken = extractBearerToken(request.headers);
  if (!accessToken) return respond(401, { error: 'Debes iniciar sesión.' });

  try {
    const user = await deps.verifyUserToken(env.supabase, accessToken);
    if (!user) return respond(401, { error: 'Tu sesión expiró. Inicia sesión nuevamente.' });

    const role = await deps.getRole(env.supabase, user.id);
    if (role !== 'admin' && role !== 'owner') {
      return respond(403, { error: 'No tienes permisos de administrador.' });
    }

    if (request.httpMethod === 'GET') {
      const config = await deps.fetchConfig(env.supabase, { throwIfMissing: false });
      return respond(200, { role, config });
    }

    const rateLimiter = deps.rateLimit ?? checkRateLimit;
    const rl = await rateLimiter(buildRateLimitKey('admin-mp', request.headers, user.id), {
      limit: 20,
      windowSeconds: 60,
      redis: env.redis
    });
    if (!rl.allowed) {
      return respond(
        429,
        { error: `Demasiadas operaciones seguidas. Espera ${rl.retryAfterSeconds} segundos.` },
        { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSeconds) }
      );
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

    if (parsed.action !== 'save_mercadopago') {
      return respond(400, { error: 'Acción no reconocida.' });
    }

    const rawCvu = typeof parsed.cvu === 'string' ? parsed.cvu.trim() : '';
    const cvu = rawCvu ? normalizeCvu(rawCvu) : null;
    if (rawCvu && !cvu) {
      return respond(400, { error: 'El CVU/CBU debe contener exactamente 22 dígitos.' });
    }

    const rawAlias = typeof parsed.alias === 'string' ? parsed.alias.trim() : '';
    const alias = rawAlias ? normalizeAlias(rawAlias) : null;
    if (rawAlias && !alias) {
      return respond(400, {
        error: 'El Alias debe tener entre 3 y 60 caracteres (letras, números, punto, guion).'
      });
    }

    const rawHolder = typeof parsed.holder === 'string' ? parsed.holder.trim() : '';
    const holder = rawHolder ? normalizeHolder(rawHolder) : null;
    if (rawHolder && !holder) {
      return respond(400, { error: 'El titular debe tener al menos 2 caracteres.' });
    }

    const note = normalizeNote(parsed.note);

    const saved = await deps.saveConfig(env.supabase, {
      cvu,
      alias,
      holder,
      note,
      actorUserId: user.id
    });
    await deps.recordAudit(env.supabase, {
      actorUserId: user.id,
      action: 'update_mercadopago_config',
      targetId: 'default',
      metadata: { hasCvu: Boolean(cvu), hasAlias: Boolean(alias), hasHolder: Boolean(holder) }
    });
    await deps.invalidateCache(env.redis);

    return respond(200, {
      ok: true,
      config: saved,
      message: 'Datos de Mercado Pago guardados.'
    });
  } catch (error) {
    if (error instanceof SupabaseAdminError) {
      if (error.status === 403 || error.status === 409 || error.status === 503) {
        return respond(error.status, { error: error.message });
      }
    }
    return respond(502, { error: 'No se pudo guardar la configuración de Mercado Pago.' });
  }
}

export type ReceiptRequest = {
  httpMethod: string;
  headers: HeaderMap;
  queryStringParameters?: Record<string, string | undefined> | null;
  fields?: Record<string, string>;
  uploadedFile?: UploadedReceiptFile | null;
};

export async function handleMercadoPagoReceiptRequest(
  request: ReceiptRequest,
  env: MercadoPagoEnv,
  deps: ReceiptDeps = defaultReceiptDeps
): Promise<MercadoPagoHttpResponse> {
  if (request.httpMethod !== 'GET' && request.httpMethod !== 'POST') {
    return respond(
      405,
      { error: 'Método no permitido.' },
      { ...NO_STORE_HEADERS, Allow: 'GET, POST' }
    );
  }

  const originCheck = validateRequestOrigin(request.headers, env.originEnv);
  if (!originCheck.allowed) {
    return respond(403, { error: originCheck.reason ?? 'Origen no permitido.' });
  }

  if (!env.supabase) {
    return respond(503, { error: 'Los comprobantes de Mercado Pago no están configurados.' });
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

    if (request.httpMethod === 'GET') {
      const rawPath = (request.queryStringParameters?.path ?? '').trim();
      if (!isValidReceiptPath(rawPath)) {
        return respond(400, { error: 'Ruta de comprobante inválida.' });
      }

      const ownsPath =
        rawPath.startsWith(`deposits/${user.id}/`) || rawPath.startsWith(`orders/${user.id}/`);
      if (!ownsPath) {
        const role = await deps.getRole(env.supabase, user.id);
        if (role !== 'admin' && role !== 'owner') {
          return respond(403, { error: 'No tienes permiso para ver este comprobante.' });
        }
      }

      const signedUrl = await deps.createSignedUrl(
        env.supabase,
        rawPath,
        SIGNED_RECEIPT_TTL_SECONDS
      );
      return respond(200, {
        ok: true,
        signedUrl,
        expiresInSeconds: SIGNED_RECEIPT_TTL_SECONDS
      });
    }

    const rateLimiter = deps.rateLimit ?? checkRateLimit;
    const rl = await rateLimiter(buildRateLimitKey('mp-receipt', request.headers, user.id), {
      limit: 10,
      windowSeconds: 60,
      redis: env.redis
    });
    if (!rl.allowed) {
      return respond(
        429,
        { error: `Demasiados envíos seguidos. Espera ${rl.retryAfterSeconds} segundos.` },
        { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSeconds) }
      );
    }

    const file = request.uploadedFile;
    if (!file || !file.bytes || file.bytes.length === 0) {
      return respond(400, { error: 'Adjunta la captura del comprobante de Mercado Pago.' });
    }
    if (file.bytes.length > MAX_RECEIPT_IMAGE_BYTES) {
      return respond(413, { error: 'La captura supera el tamaño máximo permitido de 5 MB.' });
    }
    const detected = detectUploadedImageFormat(file.bytes);
    if (!detected) {
      return respond(400, {
        error: 'Formato no permitido. Sube una captura en JPEG, PNG, WebP o AVIF.'
      });
    }

    const fields = request.fields ?? {};
    const mode = (fields.mode ?? '').trim();

    if (mode === 'deposit') {
      const depositId = (fields.depositId ?? '').trim();
      if (!UUID_PATTERN.test(depositId)) {
        return respond(400, { error: 'ID de depósito inválido.' });
      }
      const reference = (fields.reference ?? '').trim() || null;

      const uploaded = await deps.uploadReceipt(env.supabase, {
        kind: 'deposits',
        userId: user.id,
        bytes: file.bytes,
        contentType: detected.contentType,
        ext: detected.ext
      });
      await deps.attachDeposit(env.supabase, {
        userId: user.id,
        depositId,
        receiptPath: uploaded.objectPath,
        paymentReference: reference
      });

      return respond(200, {
        ok: true,
        depositId,
        receiptPath: uploaded.objectPath,
        message: 'Comprobante enviado. Tu depósito queda pendiente de verificación manual.'
      });
    }

    if (mode === 'order') {
      if (!env.centralOneApiKey) {
        return respond(503, { error: 'Falta configurar Central One en el servidor.' });
      }

      const idempotencyKey = (fields.idempotencyKey ?? '').trim();
      if (!IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
        return respond(400, { error: 'Clave de idempotencia inválida.' });
      }

      let rawItems: unknown;
      try {
        rawItems = JSON.parse(fields.items ?? '[]');
      } catch {
        return respond(400, { error: 'Lista de productos inválida.' });
      }
      if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > MAX_CART_ITEMS) {
        return respond(400, {
          error: `El carrito debe tener entre 1 y ${MAX_CART_ITEMS} productos.`
        });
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
      const bySku = new Map(catalog.items.map((item) => [item.sku, item]));

      const validatedItems: PurchaseOrderItemPayload[] = [];
      for (const entry of rawItems) {
        if (!entry || typeof entry !== 'object') {
          return respond(400, { error: 'Producto inválido en el carrito.' });
        }
        const rec = entry as Record<string, unknown>;
        const sku = typeof rec.sku === 'string' ? rec.sku.trim() : '';
        const catalogItem = bySku.get(sku);
        if (!catalogItem) {
          return respond(400, { error: `Producto no disponible en catálogo (${sku || 'vacío'}).` });
        }
        if (!catalogItem.inStock || catalogItem.priceUsdt === null || catalogItem.priceUsdt <= 0) {
          return respond(409, {
            error: `${catalogItem.gameName} · ${catalogItem.name} no tiene stock en este momento.`
          });
        }
        const playerCheck = validatePlayerDataForGame(
          catalogItem.gameId,
          catalogItem.group,
          rec.playerData
        );
        if (!playerCheck.ok) {
          return respond(400, { error: playerCheck.error });
        }

        validatedItems.push({
          sku: catalogItem.sku,
          game_name: catalogItem.gameName,
          product_name: catalogItem.name,
          price_usdt: catalogItem.priceUsdt,
          player_data: playerCheck.data,
          bonus_gems: ruleBySku.get(catalogItem.sku)?.bonusGems ?? 0
        });
      }

      const uploaded = await deps.uploadReceipt(env.supabase, {
        kind: 'orders',
        userId: user.id,
        bytes: file.bytes,
        contentType: detected.contentType,
        ext: detected.ext
      });
      const result = await deps.executeOrder(env.supabase, {
        userId: user.id,
        idempotencyKey,
        receiptPath: uploaded.objectPath,
        items: validatedItems
      });

      return respond(200, {
        ok: true,
        orderIds: result.order_ids,
        totalUsdt: Number(Number(result.total_usdt).toFixed(2)),
        itemCount: Number(result.item_count),
        receiptPath: uploaded.objectPath,
        alreadyProcessed: Boolean(result.already_processed),
        message: result.already_processed
          ? 'Este pedido ya estaba registrado con tu comprobante.'
          : 'Pedido registrado con comprobante. Queda pendiente de verificación manual por un administrador.'
      });
    }

    return respond(400, { error: 'Modo de comprobante inválido (usa deposit o order).' });
  } catch (error) {
    if (error instanceof SupabaseAdminError) {
      if (
        error.status === 400 ||
        error.status === 403 ||
        error.status === 404 ||
        error.status === 409 ||
        error.status === 503
      ) {
        return respond(error.status, { error: error.message });
      }
    }
    return respond(502, { error: 'No se pudo procesar el comprobante de Mercado Pago.' });
  }
}
