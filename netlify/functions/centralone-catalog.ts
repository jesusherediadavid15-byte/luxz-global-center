import type { Handler } from '@netlify/functions';
import {
  fetchCachedCentralOneCatalog,
  resolveMarginPercent,
  transformCentralOneCatalog,
  type PublicDynamicGame
} from '../../src/server/centralone-catalog-service.ts';
import {
  CENTRALONE_STORE_MAP,
  mergeStoreMappings
} from '../../src/server/centralone-store-map.ts';
import { listDynamicCatalog } from '../../src/server/supabase-catalog-repo.ts';

function jsonResponse(statusCode: number, body: unknown, cacheControl = 'no-store') {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl
    },
    body: JSON.stringify(body)
  };
}

function readSupabaseConfig() {
  const url = process.env.SUPABASE_URL?.trim() ?? '';
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';
  return url && publishableKey && serviceRoleKey ? { url, publishableKey, serviceRoleKey } : null;
}

export const handler: Handler = async function (event) {
  if (event.httpMethod !== 'GET') {
    return jsonResponse(405, { error: 'Método no permitido' });
  }

  const apiKey = process.env.CENTRALONE_API_KEY;
  if (!apiKey) {
    return jsonResponse(503, { error: 'Falta configurar la API' });
  }

  try {
    const marginPercent = resolveMarginPercent(process.env.CENTRALONE_MARGIN_PERCENT);
    const supabase = readSupabaseConfig();
    const dynamic = supabase
      ? await listDynamicCatalog(supabase, { includeInactive: false })
      : { games: [], items: [] };
    const storeMap = mergeStoreMappings(CENTRALONE_STORE_MAP, dynamic.games, dynamic.items);
    const dynamicGames: PublicDynamicGame[] = dynamic.games.map((game) => ({
      id: game.id,
      name: game.name,
      logo: game.logo,
      subtitle: game.subtitle,
      playerFieldLabel: game.player_field_label
    }));

    const rawCatalog = await fetchCachedCentralOneCatalog(apiKey, fetch, undefined, storeMap);
    const publicCatalog = transformCentralOneCatalog(rawCatalog, {
      marginPercent,
      storeMap,
      dynamicGames
    });
    return jsonResponse(200, publicCatalog, 'public, max-age=60');
  } catch {
    return jsonResponse(502, { error: 'No se pudo consultar Central One' });
  }
};
