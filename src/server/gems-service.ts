import {
  fetchCachedCentralOneCatalog,
  invalidateCentralOneCatalogCache,
  resolveMarginPercent,
  transformCentralOneCatalog
} from './centralone-catalog-service.ts';
import {
  CENTRALONE_STORE_MAP,
  mergeStoreMappings,
  type StoreSkuMapping
} from './centralone-store-map.ts';
import {
  DEFAULT_GEMS_SNAPSHOT,
  calculateRedeemGemsCost,
  normalizeBonusGems,
  normalizeGemsPerUsdt,
  normalizeRedeemOverride,
  type GemsSnapshot
} from './gems-types.ts';
import {
  extractBearerToken,
  validateRequestOrigin,
  type HeaderMap
} from './origin-guard.ts';
import { validatePlayerDataForGame } from './player-validation.ts';
import { buildRateLimitKey, checkRateLimit } from './rate-limiter.ts';
import { createRedisClientFromEnv, type RedisClient } from './redis-client.ts';
import { createSharedTtlCache } from './shared-cache.ts';
import {
  SupabaseAdminError,
  getAdminRole,
  verifySupabaseUserToken,
  type SupabaseAdminConfig
} from './supabase-admin-service.ts';
import { listDynamicCatalog } from './supabase-catalog-repo.ts';
import {
  deleteSkuGemRule,
  executeGemsRedemption,
  fetchGemsSnapshot,
  recordGemsAuditLog,
  saveGemSettings,
  saveSkuGemRule,
  type RedeemGemOrderItemPayload
} from './supabase-gems-repo.ts';

const GEMS_CACHE_KEY = 'lgc:gems:rules:v1';
const GEMS_CACHE_TTL_MS = 60_000;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,80}$/;
const MAX_CART_ITEMS = 20;

export type GemsHttpResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
};

export type GemsEnv = {
  supabase: SupabaseAdminConfig | null;
  centralOneApiKey: string | null;
  marginPercent: number;
  originEnv?: Record<string, string | undefined>;
  redis?: RedisClient | null;
};

export type AdminGemsDeps = {
  verifyUserToken: typeof verifySupabaseUserToken;
  getRole: typeof getAdminRole;
  fetchSnapshot: typeof fetchGemsSnapshot;
  loadDynamicCatalog?: typeof listDynamicCatalog;
  saveSettings: typeof saveGemSettings;
  saveRule: typeof saveSkuGemRule;
  deleteRule: typeof deleteSkuGemRule;
  recordAudit: typeof recordGemsAuditLog;
  invalidateCaches: (redis?: RedisClient | null) => Promise<void>;
  rateLimit?: typeof checkRateLimit;
};

export type RedeemGemsDeps = {
  verifyUserToken: typeof verifySupabaseUserToken;
  fetchCatalog: (apiKey: string, storeMap?: readonly StoreSkuMapping[]) => Promise<unknown>;
  loadDynamicCatalog?: typeof listDynamicCatalog;
  fetchGems?: typeof fetchGemsSnapshot;
  executeRedemption: typeof executeGemsRedemption;
  rateLimit?: typeof checkRateLimit;
};

const defaultGemsCache = createSharedTtlCache<GemsSnapshot>({
  key: GEMS_CACHE_KEY,
  ttlMs: GEMS_CACHE_TTL_MS
});

export function clearGemsCache(): void {
  defaultGemsCache.clear();
}

export async function invalidateGemsCache(
  redis: RedisClient | null = createRedisClientFromEnv()
): Promise<void> {
  defaultGemsCache.clear();
  if (redis?.del) {
    try {
      await redis.del(GEMS_CACHE_KEY);
    } catch {
      // Best-effort cache invalidation.
    }
  }
}

export async function invalidateGemsAndCatalogCaches(
  redis: RedisClient | null = createRedisClientFromEnv()
): Promise<void> {
  await Promise.all([invalidateGemsCache(redis), invalidateCentralOneCatalogCache(redis)]);
}

export async function getCachedGemsSnapshot(
  config: SupabaseAdminConfig | null,
  redis: RedisClient | null = null,
  fetchFn: typeof fetchGemsSnapshot = fetchGemsSnapshot
): Promise<GemsSnapshot> {
  if (!config) return { settings: { ...DEFAULT_GEMS_SNAPSHOT.settings }, rules: [] };
  try {
    return await defaultGemsCache.getOrLoad(
      () => fetchFn(config, { throwIfMissing: false }),
      redis
    );
  } catch {
    return { settings: { ...DEFAULT_GEMS_SNAPSHOT.settings }, rules: [] };
  }
}

const NO_STORE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function respond(statusCode: number, payload: unknown): GemsHttpResponse {
  return { statusCode, headers: NO_STORE_HEADERS, body: JSON.stringify(payload) };
}

export function readGemsEnv(env: Record<string, string | undefined>): GemsEnv {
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

const defaultAdminDeps: AdminGemsDeps = {
  verifyUserToken: verifySupabaseUserToken,
  getRole: getAdminRole,
  fetchSnapshot: fetchGemsSnapshot,
  loadDynamicCatalog: listDynamicCatalog,
  saveSettings: saveGemSettings,
  saveRule: saveSkuGemRule,
  deleteRule: deleteSkuGemRule,
  recordAudit: recordGemsAuditLog,
  invalidateCaches: invalidateGemsAndCatalogCaches
};

const defaultRedeemDeps: RedeemGemsDeps = {
  verifyUserToken: verifySupabaseUserToken,
  fetchCatalog: (apiKey, storeMap) =>
    fetchCachedCentralOneCatalog(apiKey, fetch, undefined, storeMap),
  loadDynamicCatalog: listDynamicCatalog,
  fetchGems: fetchGemsSnapshot,
  executeRedemption: executeGemsRedemption
};

export async function handleAdminGemsRequest(
  request: { httpMethod: string; headers: HeaderMap; body?: string | null },
  env: GemsEnv,
  deps: AdminGemsDeps = defaultAdminDeps
): Promise<GemsHttpResponse> {
  if (request.httpMethod !== 'GET' && request.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: { ...NO_STORE_HEADERS, Allow: 'GET, POST' },
      body: JSON.stringify({ error: 'Método no permitido.' })
    };
  }

  const originCheck = validateRequestOrigin(request.headers, env.originEnv);
  if (!originCheck.allowed) {
    return respond(403, { error: originCheck.reason ?? 'Origen no permitido.' });
  }

  if (!env.supabase) {
    return respond(503, { error: 'Luxz Gemas no está configurado en el servidor.' });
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
      const [snapshot, dynamic] = await Promise.all([
        deps.fetchSnapshot(env.supabase, { throwIfMissing: false }),
        deps.loadDynamicCatalog
          ? deps.loadDynamicCatalog(env.supabase, { includeInactive: true })
          : Promise.resolve({ games: [], items: [] })
      ]);
      const catalogItems = mergeStoreMappings(CENTRALONE_STORE_MAP, dynamic.games, dynamic.items).map(
        (entry) => ({
          sku: entry.sku,
          gameId: entry.gameId,
          gameName: entry.gameName,
          name: entry.name,
          group: entry.group
        })
      );
      return respond(200, {
        role,
        settings: snapshot.settings,
        rules: snapshot.rules,
        catalogItems
      });
    }

    const rateLimiter = deps.rateLimit ?? checkRateLimit;
    const rl = await rateLimiter(buildRateLimitKey('admin-gems', request.headers, user.id), {
      limit: 30,
      windowSeconds: 60,
      redis: env.redis
    });
    if (!rl.allowed) {
      return {
        statusCode: 429,
        headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSeconds) },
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

    if (parsed.action === 'save_global_rate') {
      const gemsPerUsdt = normalizeGemsPerUsdt(parsed.gemsPerUsdt);
      if (gemsPerUsdt === null) {
        return respond(400, {
          error: 'La tasa global debe ser un número entero entre 0 y 100.000 (0 desactiva el cálculo global).'
        });
      }
      const settings = await deps.saveSettings(env.supabase, {
        gemsPerUsdt,
        actorUserId: user.id
      });
      await deps.recordAudit(env.supabase, {
        actorUserId: user.id,
        action: 'update_gems_global_rate',
        targetId: 'default',
        metadata: { gemsPerUsdt }
      });
      await deps.invalidateCaches(env.redis);
      return respond(200, {
        ok: true,
        settings,
        message: 'Tasa global de canje actualizada.'
      });
    }

    if (parsed.action === 'save_sku_rule') {
      const sku = typeof parsed.sku === 'string' ? parsed.sku.trim() : '';
      if (sku.length < 3 || sku.length > 64) {
        return respond(400, { error: 'Selecciona un SKU válido.' });
      }
      const bonusGems = normalizeBonusGems(parsed.bonusGems);
      if (bonusGems === null) {
        return respond(400, { error: 'El bono debe ser un número entero entre 0 y 100.000.' });
      }
      const redeemEnabled =
        typeof parsed.redeemEnabled === 'boolean' ? parsed.redeemEnabled : true;
      const redeemGemsOverride = normalizeRedeemOverride(parsed.redeemGemsOverride);
      if (redeemGemsOverride === undefined) {
        return respond(400, {
          error: 'El costo manual en gemas debe ser vacío o un entero entre 1 y 1.000.000.'
        });
      }

      const rule = await deps.saveRule(env.supabase, {
        sku,
        bonusGems,
        redeemEnabled,
        redeemGemsOverride,
        actorUserId: user.id
      });
      await deps.recordAudit(env.supabase, {
        actorUserId: user.id,
        action: 'update_sku_gem_rule',
        targetId: sku,
        metadata: { bonusGems, redeemEnabled, redeemGemsOverride }
      });
      await deps.invalidateCaches(env.redis);
      return respond(200, {
        ok: true,
        rule,
        message: `Regla de Luxz Gemas guardada para ${sku}.`
      });
    }

    if (parsed.action === 'delete_sku_rule') {
      const sku = typeof parsed.sku === 'string' ? parsed.sku.trim() : '';
      if (sku.length < 3 || sku.length > 64) {
        return respond(400, { error: 'SKU inválido.' });
      }
      await deps.deleteRule(env.supabase, sku);
      await deps.recordAudit(env.supabase, {
        actorUserId: user.id,
        action: 'delete_sku_gem_rule',
        targetId: sku
      });
      await deps.invalidateCaches(env.redis);
      return respond(200, {
        ok: true,
        sku,
        message: `Regla eliminada para ${sku}.`
      });
    }

    return respond(400, { error: 'Acción de Luxz Gemas no reconocida.' });
  } catch (error) {
    if (error instanceof SupabaseAdminError) {
      if (error.status === 403 || error.status === 409 || error.status === 503) {
        return respond(error.status, { error: error.message });
      }
    }
    return respond(502, { error: 'No se pudo completar la operación de Luxz Gemas.' });
  }
}

export async function handleRedeemGemsRequest(
  request: { httpMethod: string; headers: HeaderMap; body?: string | null },
  env: GemsEnv,
  deps: RedeemGemsDeps = defaultRedeemDeps
): Promise<GemsHttpResponse> {
  if (request.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: { ...NO_STORE_HEADERS, Allow: 'POST' },
      body: JSON.stringify({ error: 'Método no permitido.' })
    };
  }

  const originCheck = validateRequestOrigin(request.headers, env.originEnv);
  if (!originCheck.allowed) {
    return respond(403, { error: originCheck.reason ?? 'Origen no permitido.' });
  }

  if (!env.centralOneApiKey || !env.supabase) {
    return respond(503, { error: 'El canje con Luxz Gemas no está configurado en el servidor.' });
  }

  const accessToken = extractBearerToken(request.headers);
  if (!accessToken) {
    return respond(401, { error: 'Debes iniciar sesión para canjear Luxz Gemas.' });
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
    const rl = await rateLimiter(buildRateLimitKey('redeem-gems', request.headers, user.id), {
      limit: 8,
      windowSeconds: 60,
      redis: env.redis
    });
    if (!rl.allowed) {
      return {
        statusCode: 429,
        headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSeconds) },
        body: JSON.stringify({
          error: `Demasiados intentos seguidos. Espera ${rl.retryAfterSeconds} segundos.`
        })
      };
    }

    const [dynamic, gemsSnapshot] = await Promise.all([
      deps.loadDynamicCatalog
        ? deps.loadDynamicCatalog(env.supabase, { includeInactive: false })
        : Promise.resolve({ games: [], items: [] }),
      deps.fetchGems
        ? getCachedGemsSnapshot(env.supabase, env.redis, deps.fetchGems)
        : getCachedGemsSnapshot(env.supabase, env.redis)
    ]);
    const ruleBySku = new Map(gemsSnapshot.rules.map((r) => [r.sku, r]));
    const storeMap = mergeStoreMappings(CENTRALONE_STORE_MAP, dynamic.games, dynamic.items);
    const rawCatalog = await deps.fetchCatalog(env.centralOneApiKey, storeMap);
    const catalog = transformCentralOneCatalog(rawCatalog, {
      marginPercent: env.marginPercent,
      storeMap
    });
    const bySku = new Map(catalog.items.map((item) => [item.sku, item]));

    const validatedItems: RedeemGemOrderItemPayload[] = [];
    for (const entry of rawItems) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        return respond(400, { error: 'Producto inválido en el carrito.' });
      }
      const rec = entry as Record<string, unknown>;
      const sku = typeof rec.sku === 'string' ? rec.sku.trim() : '';
      const catalogItem = bySku.get(sku);
      if (!catalogItem || catalogItem.priceUsdt === null) {
        return respond(409, { error: `El producto ${sku || 'vacío'} no está disponible.` });
      }
      if (!catalogItem.inStock) {
        return respond(409, {
          error: `${catalogItem.gameName} · ${catalogItem.name} no tiene stock en este momento.`
        });
      }

      const gemsCost = calculateRedeemGemsCost({
        priceUsdt: catalogItem.priceUsdt,
        gemsPerUsdt: gemsSnapshot.settings.gemsPerUsdt,
        rule: ruleBySku.get(sku) ?? null
      });
      if (!gemsCost || gemsCost <= 0) {
        return respond(400, {
          error: `${catalogItem.gameName} · ${catalogItem.name} no está habilitado para canje con Luxz Gemas.`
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
        gems_cost: gemsCost,
        player_data: playerCheck.data
      });
    }

    const result = await deps.executeRedemption(env.supabase, {
      userId: user.id,
      idempotencyKey,
      items: validatedItems
    });

    return respond(200, {
      ok: true,
      orderIds: result.order_ids,
      totalGems: Number(result.total_gems),
      itemCount: Number(result.item_count),
      balanceAfter: Number(result.balance_after),
      alreadyProcessed: Boolean(result.already_processed),
      message: result.already_processed
        ? `Este canje ya había sido confirmado (${Number(result.total_gems)} Luxz Gemas). Saldo actual: ${Number(result.balance_after)} gemas.`
        : `Canje confirmado. Se descontaron ${Number(result.total_gems)} Luxz Gemas. Saldo restante: ${Number(result.balance_after)} gemas.`
    });
  } catch (error) {
    if (error instanceof SupabaseAdminError) {
      if (error.status === 409 || error.status === 503) {
        return respond(error.status, { error: error.message });
      }
    }
    return respond(502, { error: 'No se pudo procesar el canje con Luxz Gemas.' });
  }
}
