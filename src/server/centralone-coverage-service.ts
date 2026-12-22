import { CentralOneUpstreamError } from './centralone-catalog-service.ts';
import { CENTRALONE_STORE_MAP } from './centralone-store-map.ts';
import { createRedisClientFromEnv, type RedisClient } from './redis-client.ts';
import { createSharedTtlCache } from './shared-cache.ts';

export const CENTRALONE_COVERAGE_URL =
  'https://portal.centraloneglobal.com/api/v1/player/validate/coverage';
export const CENTRALONE_COVERAGE_CACHE_TTL_MS = 300_000;

const STORE_GAME_NAMES = new Set(CENTRALONE_STORE_MAP.map((entry) => entry.gameName));

export type RawCoverageGame = {
  game?: unknown;
  regions?: unknown;
  requires_server?: unknown;
};

export type RawCoverageProduct = {
  product_id?: unknown;
  name?: unknown;
  region?: unknown;
  game?: unknown;
};

export type PublicCoverageGame = {
  game: string;
  regions: string[];
  requiresServer: boolean;
};

export type PublicCoverageResponse = {
  source: 'central-one';
  updatedAt: string;
  games: PublicCoverageGame[];
  supportedProductCount: number;
};

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0);
}

export function normalizeCoverageResponse(
  payload: unknown,
  options?: {
    storeGameNames?: ReadonlySet<string>;
    now?: Date;
  }
): PublicCoverageResponse {
  const record =
    payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const rawGames = record && Array.isArray(record.games) ? record.games : null;
  if (!rawGames) {
    throw new Error('Respuesta de cobertura de Central One inválida.');
  }

  const allowedGames = options?.storeGameNames ?? STORE_GAME_NAMES;
  const games: PublicCoverageGame[] = [];

  for (const entry of rawGames) {
    if (!entry || typeof entry !== 'object') continue;
    const game = entry as RawCoverageGame;
    if (typeof game.game !== 'string' || !allowedGames.has(game.game)) continue;
    games.push({
      game: game.game,
      regions: toStringArray(game.regions),
      requiresServer: Boolean(game.requires_server)
    });
  }

  const rawProducts = record && Array.isArray(record.products) ? record.products : [];
  let supportedProductCount = 0;
  for (const entry of rawProducts) {
    if (!entry || typeof entry !== 'object') continue;
    const product = entry as RawCoverageProduct;
    if (typeof product.game === 'string' && allowedGames.has(product.game)) {
      supportedProductCount += 1;
    }
  }

  return {
    source: 'central-one',
    updatedAt: (options?.now ?? new Date()).toISOString(),
    games,
    supportedProductCount
  };
}

export async function fetchCentralOneCoverage(
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<unknown> {
  const response = await fetchImpl(CENTRALONE_COVERAGE_URL, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json'
    }
  });

  if (!response.ok) {
    throw new CentralOneUpstreamError('Central One rechazó la consulta de cobertura', response.status);
  }

  return response.json();
}

const defaultCoverageCache = createSharedTtlCache<PublicCoverageResponse>({
  key: 'lgc:coverage:store:v1',
  ttlMs: CENTRALONE_COVERAGE_CACHE_TTL_MS
});

export async function getCachedCentralOneCoverage(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  redis: RedisClient | null = createRedisClientFromEnv()
): Promise<PublicCoverageResponse> {
  return defaultCoverageCache.getOrLoad(async () => {
    const raw = await fetchCentralOneCoverage(apiKey, fetchImpl);
    return normalizeCoverageResponse(raw);
  }, redis);
}

export function clearCentralOneCoverageCache(): void {
  defaultCoverageCache.clear();
}
