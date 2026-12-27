import { CENTRALONE_STORE_MAP, type StoreGameId, type StoreSkuMapping } from './centralone-store-map.ts';
import { calculateRedeemGemsCost, type GemsSnapshot } from './gems-types.ts';
import { createRedisClientFromEnv, type RedisClient } from './redis-client.ts';
import { createSharedTtlCache } from './shared-cache.ts';

export const CENTRALONE_CATALOG_URL = 'https://portal.centraloneglobal.com/api/v1/catalog';
export const DEFAULT_MARGIN_PERCENT = 3.0;
export const CENTRALONE_CATALOG_CACHE_TTL_MS = 120_000;
const MAX_MARGIN_PERCENT = 500;
const EPSILON = 1e-9;

export type RawCentralOneItem = {
  sku?: unknown;
  name?: unknown;
  display_name?: unknown;
  product_family_name?: unknown;
  region?: unknown;
  status?: unknown;
  in_stock?: unknown;
  reseller_price?: unknown;
  requires_target?: unknown;
  target_fields?: unknown;
  price_updated_at?: unknown;
};

export type PublicDynamicGame = {
  id: string;
  name: string;
  logo: string;
  subtitle: string;
  playerFieldLabel: string;
};

export type CentralOneSearchMatch = {
  sku: string;
  name: string;
  familyName: string | null;
  region: string | null;
  priceUsdt: number | null;
  inStock: boolean;
};

export type PublicCatalogItem = {
  sku: string;
  gameId: StoreGameId;
  gameName: string;
  name: string;
  group: string | null;
  region: string | null;
  currency: 'USDT';
  priceUsdt: number | null;
  inStock: boolean;
  requiresTarget: boolean;
  targetFields: string[];
  priceUpdatedAt: string | null;
  bonusGems?: number;
  redeemGemsCost?: number | null;
};

export type PublicCatalogResponse = {
  source: 'central-one';
  currency: 'USDT';
  updatedAt: string;
  itemCount: number;
  items: PublicCatalogItem[];
  dynamicGames?: PublicDynamicGame[];
};

export function resolveMarginPercent(raw?: string | number | null): number {
  if (raw == null || raw === '') return DEFAULT_MARGIN_PERCENT;
  const parsed = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_MARGIN_PERCENT) {
    return DEFAULT_MARGIN_PERCENT;
  }
  return parsed;
}

/**
 * Computes public USDT price rounded UP to 2 decimals so margin never drops below target.
 */
export function calculatePublicPriceUsdt(
  resellerPrice: unknown,
  marginPercent: number = DEFAULT_MARGIN_PERCENT
): number | null {
  const cost =
    typeof resellerPrice === 'number'
      ? resellerPrice
      : typeof resellerPrice === 'string'
        ? Number(resellerPrice.trim())
        : NaN;

  if (!Number.isFinite(cost) || cost <= 0) return null;
  if (!Number.isFinite(marginPercent) || marginPercent < 0) return null;

  const markedUp = cost * (1 + marginPercent / 100);
  return Math.ceil(markedUp * 100 - EPSILON) / 100;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0);
}

export function transformCentralOneCatalog(
  payload: unknown,
  options?: {
    marginPercent?: number;
    storeMap?: readonly StoreSkuMapping[];
    dynamicGames?: readonly PublicDynamicGame[];
    gemsSnapshot?: GemsSnapshot;
    now?: Date;
  }
): PublicCatalogResponse {
  const record =
    payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const rawItems = record && Array.isArray(record.items) ? record.items : null;
  if (!rawItems) {
    throw new Error('Respuesta de catálogo de Central One inválida.');
  }

  const marginPercent = resolveMarginPercent(options?.marginPercent ?? DEFAULT_MARGIN_PERCENT);
  const storeMap = options?.storeMap ?? CENTRALONE_STORE_MAP;
  const gemsSnapshot = options?.gemsSnapshot;
  const ruleBySku = gemsSnapshot ? new Map(gemsSnapshot.rules.map((r) => [r.sku, r])) : null;
  const bySku = new Map<string, RawCentralOneItem>();

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as RawCentralOneItem;
    if (typeof item.sku === 'string' && item.sku.length > 0) {
      bySku.set(item.sku, item);
    }
  }

  const items: PublicCatalogItem[] = storeMap.map((mapping) => {
    const raw = bySku.get(mapping.sku);
    const priceUsdt = raw ? calculatePublicPriceUsdt(raw.reseller_price, marginPercent) : null;
    const isActive = raw?.status === 'active';
    const hasStock = Boolean(raw?.in_stock);

    const item: PublicCatalogItem = {
      sku: mapping.sku,
      gameId: mapping.gameId,
      gameName: mapping.gameName,
      name: mapping.name,
      group: mapping.group,
      region: typeof raw?.region === 'string' ? raw.region : null,
      currency: 'USDT',
      priceUsdt,
      inStock: isActive && hasStock && priceUsdt !== null,
      requiresTarget: Boolean(raw?.requires_target),
      targetFields: toStringArray(raw?.target_fields),
      priceUpdatedAt: typeof raw?.price_updated_at === 'string' ? raw.price_updated_at : null
    };

    if (gemsSnapshot && ruleBySku) {
      const rule = ruleBySku.get(mapping.sku) ?? null;
      item.bonusGems = rule?.bonusGems ?? 0;
      item.redeemGemsCost = calculateRedeemGemsCost({
        priceUsdt,
        gemsPerUsdt: gemsSnapshot.settings.gemsPerUsdt,
        rule
      });
    }

    return item;
  });

  const response: PublicCatalogResponse = {
    source: 'central-one',
    currency: 'USDT',
    updatedAt: (options?.now ?? new Date()).toISOString(),
    itemCount: items.length,
    items
  };
  if (options?.dynamicGames && options.dynamicGames.length > 0) {
    response.dynamicGames = [...options.dynamicGames];
  }
  return response;
}

/**
 * Searches Central One raw catalog for owner SKU selection without exposing reseller_price.
 */
export function searchCentralOneCatalogItems(
  payload: unknown,
  query: string,
  marginPercent: number = DEFAULT_MARGIN_PERCENT,
  limit = 25
): CentralOneSearchMatch[] {
  const record =
    payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const rawItems = record && Array.isArray(record.items) ? record.items : null;
  if (!rawItems) return [];

  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (!tokens.length) return [];

  const resolvedMargin = resolveMarginPercent(marginPercent);
  const matches: CentralOneSearchMatch[] = [];

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as RawCentralOneItem;
    const sku = typeof item.sku === 'string' ? item.sku.trim() : '';
    if (!sku || item.status !== 'active') continue;

    const name =
      (typeof item.name === 'string' && item.name.trim()) ||
      (typeof item.display_name === 'string' && item.display_name.trim()) ||
      sku;
    const familyName =
      typeof item.product_family_name === 'string' && item.product_family_name.trim()
        ? item.product_family_name.trim()
        : null;
    const region = typeof item.region === 'string' && item.region.trim() ? item.region.trim() : null;

    const haystack = `${sku} ${name} ${familyName ?? ''} ${region ?? ''}`.toLowerCase();
    if (!tokens.every((token) => haystack.includes(token))) continue;

    const priceUsdt = calculatePublicPriceUsdt(item.reseller_price, resolvedMargin);
    matches.push({
      sku,
      name,
      familyName,
      region,
      priceUsdt,
      inStock: Boolean(item.in_stock) && priceUsdt !== null
    });

    if (matches.length >= limit) break;
  }

  return matches;
}

export class CentralOneUpstreamError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = 'CentralOneUpstreamError';
    this.status = status;
  }
}

export async function fetchCentralOneCatalog(
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<unknown> {
  const response = await fetchImpl(CENTRALONE_CATALOG_URL, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json'
    }
  });

  if (!response.ok) {
    throw new CentralOneUpstreamError('Central One rechazó la consulta', response.status);
  }

  return response.json();
}

/**
 * Keeps only raw entries matching configured store SKUs to minimize serverless cache memory.
 */
export function extractStoreRawCatalog(
  payload: unknown,
  storeMap: readonly StoreSkuMapping[] = CENTRALONE_STORE_MAP
): { items: RawCentralOneItem[] } {
  const record =
    payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const rawItems = record && Array.isArray(record.items) ? record.items : null;
  if (!rawItems) {
    throw new Error('Respuesta de catálogo de Central One inválida.');
  }

  const allowedSkus = new Set(storeMap.map((entry) => entry.sku));
  const items: RawCentralOneItem[] = [];

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as RawCentralOneItem;
    if (typeof item.sku === 'string' && allowedSkus.has(item.sku)) {
      items.push(item);
    }
  }

  return { items };
}

const defaultStoreCatalogCache = createSharedTtlCache<{ items: RawCentralOneItem[] }>({
  key: 'lgc:catalog:store:v1',
  ttlMs: CENTRALONE_CATALOG_CACHE_TTL_MS
});

export async function fetchCachedCentralOneCatalog(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  redis: RedisClient | null = createRedisClientFromEnv(),
  storeMap: readonly StoreSkuMapping[] = CENTRALONE_STORE_MAP
): Promise<{ items: RawCentralOneItem[] }> {
  const cached = await defaultStoreCatalogCache.getOrLoad(async () => {
    const raw = await fetchCentralOneCatalog(apiKey, fetchImpl);
    return extractStoreRawCatalog(raw, storeMap);
  }, redis);

  // If dynamic SKUs were added after the cache warmed, reload once with the expanded storeMap.
  if (storeMap.length > CENTRALONE_STORE_MAP.length) {
    const cachedSkus = new Set(cached.items.map((entry) => entry.sku));
    const missingExtra = storeMap
      .slice(CENTRALONE_STORE_MAP.length)
      .some((entry) => !cachedSkus.has(entry.sku));
    if (missingExtra) {
      defaultStoreCatalogCache.clear();
      const raw = await fetchCentralOneCatalog(apiKey, fetchImpl);
      return extractStoreRawCatalog(raw, storeMap);
    }
  }

  return cached;
}

export function clearCentralOneCatalogCache(): void {
  defaultStoreCatalogCache.clear();
}

export async function invalidateCentralOneCatalogCache(
  redis: RedisClient | null = createRedisClientFromEnv()
): Promise<void> {
  defaultStoreCatalogCache.clear();
  if (redis?.del) {
    try {
      await redis.del('lgc:catalog:store:v1');
    } catch {
      // Best-effort cache invalidation.
    }
  }
}
