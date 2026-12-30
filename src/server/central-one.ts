import {
  fetchCachedCentralOneCatalog,
  resolveMarginPercent,
  transformCentralOneCatalog,
  type PublicDynamicGame
} from './centralone-catalog-service.ts';
import { getCachedCentralOneCoverage } from './centralone-coverage-service.ts';
import { CENTRALONE_STORE_MAP, mergeStoreMappings } from './centralone-store-map.ts';
import type { ServerEnv } from './env.ts';
import { getCachedGemsSnapshot } from './gems-service.ts';
import { jsonResponse, methodNotAllowed } from './http.ts';
import { createRedisClientFromEnv } from './redis-client.ts';
import { listDynamicCatalog } from './supabase-catalog-repo.ts';
import { listPriceOverrides } from './admin-pricing-repo.ts';

function readSupabaseConfig(env: ServerEnv) {
  const url = env.SUPABASE_URL?.trim() ?? '';
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';
  return url && publishableKey && serviceRoleKey ? { url, publishableKey, serviceRoleKey } : null;
}

export async function handleCentralOne(method: string, env: ServerEnv): Promise<Response> {
  if (method !== 'GET') return methodNotAllowed('GET');

  const apiKey = env.CENTRALONE_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse(
      { error: 'Falta configurar la API' },
      503,
      { 'cache-control': 'no-store' }
    );
  }

  try {
    const coverage = await getCachedCentralOneCoverage(
      apiKey,
      fetch,
      createRedisClientFromEnv(env)
    );
    return jsonResponse(coverage, 200, { 'cache-control': 'public, max-age=60' });
  } catch {
    return jsonResponse(
      { error: 'No se pudo consultar la cobertura' },
      502,
      { 'cache-control': 'no-store' }
    );
  }
}

export async function handleCentralOneCatalog(method: string, env: ServerEnv): Promise<Response> {
  if (method !== 'GET') return methodNotAllowed('GET');

  const apiKey = env.CENTRALONE_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse(
      { error: 'Falta configurar la API' },
      503,
      { 'cache-control': 'no-store' }
    );
  }

  try {
    const marginPercent = resolveMarginPercent(env.CENTRALONE_MARGIN_PERCENT);
    const redis = createRedisClientFromEnv(env);
    const supabase = readSupabaseConfig(env);
    const [dynamic, gemsSnapshot, priceOverrides] = await Promise.all([
      supabase
        ? listDynamicCatalog(supabase, { includeInactive: false })
        : Promise.resolve({ games: [], items: [] }),
      getCachedGemsSnapshot(supabase, redis),
      supabase
        ? listPriceOverrides(supabase).catch(() => [])
        : Promise.resolve([])
    ]);
    const storeMap = mergeStoreMappings(CENTRALONE_STORE_MAP, dynamic.games, dynamic.items);
    const dynamicGames: PublicDynamicGame[] = dynamic.games.map((game) => ({
      id: game.id,
      name: game.name,
      logo: game.logo,
      subtitle: game.subtitle,
      playerFieldLabel: game.player_field_label
    }));

    const rawCatalog = await fetchCachedCentralOneCatalog(
      apiKey,
      fetch,
      redis,
      storeMap
    );
    const publicCatalog = transformCentralOneCatalog(rawCatalog, {
      marginPercent,
      storeMap,
      dynamicGames,
      gemsSnapshot
    });
    const overrideBySku = new Map(priceOverrides.map((row) => [row.sku, row]));
    for (const item of publicCatalog.items) {
      const override = overrideBySku.get(item.sku);
      if (!override) continue;
      item.priceUsdt = override.sale_usdt ?? item.priceUsdt;
      item.inStock = override.is_active && item.inStock;
    }
    return jsonResponse(publicCatalog, 200, { 'cache-control': 'public, max-age=60' });
  } catch {
    return jsonResponse(
      { error: 'No se pudo consultar Central One' },
      502,
      { 'cache-control': 'no-store' }
    );
  }
}
