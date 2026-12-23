import {
  fetchCentralOneCatalog,
  invalidateCentralOneCatalogCache,
  resolveMarginPercent,
  searchCentralOneCatalogItems
} from './centralone-catalog-service.ts';
import {
  extractBearerToken,
  validateRequestOrigin,
  type HeaderMap
} from './origin-guard.ts';
import { buildRateLimitKey, checkRateLimit } from './rate-limiter.ts';
import { createRedisClientFromEnv, type RedisClient } from './redis-client.ts';
import {
  getAdminRole,
  SupabaseAdminError,
  verifySupabaseUserToken,
  type SupabaseAdminConfig
} from './supabase-admin-service.ts';
import {
  addDynamicCatalogItem,
  deleteDynamicCatalogItem,
  listDynamicCatalog,
  recordCatalogAuditLog,
  saveDynamicGame,
  toggleDynamicGame
} from './supabase-catalog-repo.ts';

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,31}$/;
const SKU_PATTERN = /^[A-Za-z0-9._-]{3,64}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUILTIN_GAME_IDS = new Set(['ff', 'roblox', 'blood', 'pubg', 'ml', 'delta']);

export type AdminCatalogRequest = {
  httpMethod: string;
  headers: HeaderMap;
  queryStringParameters?: Record<string, string | undefined> | null;
  body?: string | null;
};

export type AdminCatalogResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
};

export type AdminCatalogEnv = {
  supabase: SupabaseAdminConfig | null;
  centralOneApiKey: string | null;
  marginPercent: number;
  originEnv?: Record<string, string | undefined>;
  redis?: RedisClient | null;
};

export type AdminCatalogDeps = {
  verifyUserToken: typeof verifySupabaseUserToken;
  getRole: typeof getAdminRole;
  listCatalog: typeof listDynamicCatalog;
  saveGame: typeof saveDynamicGame;
  toggleGame: typeof toggleDynamicGame;
  addItem: typeof addDynamicCatalogItem;
  deleteItem: typeof deleteDynamicCatalogItem;
  recordAudit: typeof recordCatalogAuditLog;
  fetchRawCentralOne: (apiKey: string) => Promise<unknown>;
  invalidateCache: (redis?: RedisClient | null) => Promise<void>;
  rateLimit?: typeof checkRateLimit;
};

const defaultDeps: AdminCatalogDeps = {
  verifyUserToken: verifySupabaseUserToken,
  getRole: getAdminRole,
  listCatalog: listDynamicCatalog,
  saveGame: saveDynamicGame,
  toggleGame: toggleDynamicGame,
  addItem: addDynamicCatalogItem,
  deleteItem: deleteDynamicCatalogItem,
  recordAudit: recordCatalogAuditLog,
  fetchRawCentralOne: (apiKey) => fetchCentralOneCatalog(apiKey),
  invalidateCache: invalidateCentralOneCatalogCache
};

const RESPONSE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function respond(statusCode: number, payload: unknown): AdminCatalogResponse {
  return {
    statusCode,
    headers: RESPONSE_HEADERS,
    body: JSON.stringify(payload)
  };
}

export function isSafeLogoUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 400) return false;
  if (trimmed.startsWith('/images/') && !trimmed.includes('..')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeGameSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

export function readAdminCatalogEnv(env: Record<string, string | undefined>): AdminCatalogEnv {
  const url = env.SUPABASE_URL?.trim() ?? '';
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';
  const centralOneApiKey = env.CENTRALONE_API_KEY?.trim() ?? '';

  return {
    supabase: url && publishableKey && serviceRoleKey ? { url, publishableKey, serviceRoleKey } : null,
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

export async function handleAdminCatalogRequest(
  request: AdminCatalogRequest,
  env: AdminCatalogEnv,
  deps: AdminCatalogDeps = defaultDeps
): Promise<AdminCatalogResponse> {
  if (request.httpMethod !== 'GET' && request.httpMethod !== 'POST') {
    return respond(405, { error: 'Método no permitido.' });
  }

  const originCheck = validateRequestOrigin(request.headers, env.originEnv);
  if (!originCheck.allowed) {
    return respond(403, { error: originCheck.reason ?? 'Origen no permitido.' });
  }

  if (!env.supabase) {
    return respond(503, { error: 'Supabase no está configurado en el servidor.' });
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
    if (role !== 'owner') {
      return respond(403, { error: 'Solo el propietario (owner) puede gestionar juegos del catálogo.' });
    }

    if (request.httpMethod === 'GET') {
      const searchQuery = request.queryStringParameters?.q?.trim() ?? '';
      if (searchQuery) {
        if (searchQuery.length < 2) {
          return respond(400, { error: 'Escribe al menos 2 caracteres para buscar en Central One.' });
        }
        if (!env.centralOneApiKey) {
          return respond(503, { error: 'Falta configurar CENTRALONE_API_KEY en el servidor.' });
        }
        const raw = await deps.fetchRawCentralOne(env.centralOneApiKey);
        const matches = searchCentralOneCatalogItems(raw, searchQuery, env.marginPercent, 25);
        return respond(200, { query: searchQuery, matches });
      }

      const snapshot = await deps.listCatalog(env.supabase, {
        includeInactive: true,
        throwIfMissing: true
      });
      return respond(200, { games: snapshot.games, items: snapshot.items });
    }

    const rateLimiter = deps.rateLimit ?? checkRateLimit;
    const rl = await rateLimiter(buildRateLimitKey('admin-catalog', request.headers, user.id), {
      limit: 30,
      windowSeconds: 60,
      redis: env.redis
    });
    if (!rl.allowed) {
      return {
        statusCode: 429,
        headers: { ...RESPONSE_HEADERS, 'Retry-After': String(rl.retryAfterSeconds) },
        body: JSON.stringify({
          error: `Demasiados cambios seguidos. Espera ${rl.retryAfterSeconds} segundos.`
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

    if (parsed.action === 'save_game') {
      const name = typeof parsed.name === 'string' ? parsed.name.trim() : '';
      const rawId = typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id : name;
      const id = normalizeGameSlug(rawId);
      const logo = typeof parsed.logo === 'string' ? parsed.logo.trim() : '';
      const subtitle =
        typeof parsed.subtitle === 'string' && parsed.subtitle.trim()
          ? parsed.subtitle.trim().slice(0, 120)
          : 'Paquetes disponibles';
      const playerFieldLabel =
        typeof parsed.playerFieldLabel === 'string' && parsed.playerFieldLabel.trim()
          ? parsed.playerFieldLabel.trim().slice(0, 60)
          : 'ID de jugador';

      if (name.length < 2 || name.length > 60) {
        return respond(400, { error: 'El nombre del juego debe tener entre 2 y 60 caracteres.' });
      }
      if (!SLUG_PATTERN.test(id) || BUILTIN_GAME_IDS.has(id)) {
        return respond(400, {
          error: 'El ID del juego es inválido o coincide con un juego base existente.'
        });
      }
      if (!isSafeLogoUrl(logo)) {
        return respond(400, {
          error: 'La imagen debe ser una URL https:// válida o una ruta local /images/...'
        });
      }

      const saved = await deps.saveGame(env.supabase, {
        id,
        name,
        logo,
        subtitle,
        playerFieldLabel,
        actorUserId: user.id
      });
      await deps.recordAudit(env.supabase, {
        actorUserId: user.id,
        action: 'catalog_save_game',
        targetType: 'catalog_game',
        targetId: saved.id,
        metadata: { name: saved.name }
      });
      await deps.invalidateCache(env.redis);
      return respond(200, {
        ok: true,
        game: saved,
        message: `Juego "${saved.name}" guardado correctamente.`
      });
    }

    if (parsed.action === 'toggle_game') {
      const gameId = typeof parsed.gameId === 'string' ? parsed.gameId.trim() : '';
      if (!SLUG_PATTERN.test(gameId)) {
        return respond(400, { error: 'ID de juego inválido.' });
      }
      if (typeof parsed.isActive !== 'boolean') {
        return respond(400, { error: 'Estado isActive inválido.' });
      }
      const updated = await deps.toggleGame(env.supabase, gameId, parsed.isActive);
      await deps.recordAudit(env.supabase, {
        actorUserId: user.id,
        action: 'catalog_toggle_game',
        targetType: 'catalog_game',
        targetId: updated.id,
        metadata: { isActive: updated.is_active }
      });
      await deps.invalidateCache(env.redis);
      return respond(200, {
        ok: true,
        game: updated,
        message: updated.is_active
          ? `Juego "${updated.name}" activado en la tienda.`
          : `Juego "${updated.name}" pausado.`
      });
    }

    if (parsed.action === 'add_item') {
      const gameId = typeof parsed.gameId === 'string' ? parsed.gameId.trim() : '';
      const sku = typeof parsed.sku === 'string' ? parsed.sku.trim() : '';
      const name = typeof parsed.name === 'string' ? parsed.name.trim() : '';
      const itemGroup =
        typeof parsed.itemGroup === 'string' && parsed.itemGroup.trim()
          ? parsed.itemGroup.trim().slice(0, 60)
          : null;

      if (!SLUG_PATTERN.test(gameId)) {
        return respond(400, { error: 'Selecciona un juego válido.' });
      }
      if (!SKU_PATTERN.test(sku)) {
        return respond(400, { error: 'SKU de Central One inválido.' });
      }
      if (name.length < 2 || name.length > 80) {
        return respond(400, { error: 'El nombre del paquete debe tener entre 2 y 80 caracteres.' });
      }

      const item = await deps.addItem(env.supabase, { gameId, sku, name, itemGroup });
      await deps.recordAudit(env.supabase, {
        actorUserId: user.id,
        action: 'catalog_add_item',
        targetType: 'catalog_item',
        targetId: item.id,
        metadata: { gameId: item.game_id, sku: item.sku, name: item.name }
      });
      await deps.invalidateCache(env.redis);
      return respond(200, {
        ok: true,
        item,
        message: `Paquete "${item.name}" (${item.sku}) agregado.`
      });
    }

    if (parsed.action === 'delete_item') {
      const itemId = typeof parsed.itemId === 'string' ? parsed.itemId.trim() : '';
      if (!UUID_PATTERN.test(itemId)) {
        return respond(400, { error: 'ID de paquete inválido.' });
      }
      await deps.deleteItem(env.supabase, itemId);
      await deps.recordAudit(env.supabase, {
        actorUserId: user.id,
        action: 'catalog_delete_item',
        targetType: 'catalog_item',
        targetId: itemId
      });
      await deps.invalidateCache(env.redis);
      return respond(200, { ok: true, message: 'Paquete eliminado del catálogo.' });
    }

    return respond(400, { error: 'Acción de catálogo no reconocida.' });
  } catch (error) {
    if (error instanceof SupabaseAdminError) {
      if (error.status === 403 || error.status === 404 || error.status === 409 || error.status === 503) {
        return respond(error.status, { error: error.message });
      }
    }
    return respond(502, { error: 'No se pudo completar la operación del catálogo.' });
  }
}
