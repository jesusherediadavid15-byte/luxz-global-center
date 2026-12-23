export type OwnerCatalogGame = {
  id: string;
  name: string;
  logo: string;
  subtitle: string;
  player_field_label: string;
  is_active: boolean;
  sort_order: number;
};

export type OwnerCatalogItem = {
  id: string;
  game_id: string;
  sku: string;
  name: string;
  item_group: string | null;
  is_active: boolean;
  sort_order: number;
};

export type CentralOneSearchItem = {
  sku: string;
  name: string;
  familyName: string | null;
  region: string | null;
  priceUsdt: number | null;
  inStock: boolean;
};

export type OwnerCatalogLoadResult =
  | { ok: true; games: OwnerCatalogGame[]; items: OwnerCatalogItem[] }
  | { ok: false; message: string };

export type CentralOneSearchResult =
  | { ok: true; matches: CentralOneSearchItem[] }
  | { ok: false; message: string };

export type OwnerCatalogMutationPayload =
  | {
      action: 'save_game';
      id?: string;
      name: string;
      logo: string;
      subtitle?: string;
      playerFieldLabel?: string;
    }
  | { action: 'toggle_game'; gameId: string; isActive: boolean }
  | { action: 'add_item'; gameId: string; sku: string; name: string; itemGroup?: string }
  | { action: 'delete_item'; itemId: string };

export type OwnerCatalogMutationResult = {
  ok: boolean;
  message: string;
};

async function readJsonSafe(response: Response): Promise<Record<string, unknown> | null> {
  if (!response.headers.get('content-type')?.includes('application/json')) return null;
  try {
    const parsed = await response.json();
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function fetchOwnerCatalog(
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<OwnerCatalogLoadResult> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión.' };
  let response: Response;
  try {
    response = await fetchImpl('/.netlify/functions/admin-catalog', {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store'
    });
  } catch {
    return { ok: false, message: 'No se pudo conectar con el gestor de catálogo.' };
  }

  const body = await readJsonSafe(response);
  if (!body) {
    return { ok: false, message: 'Requiere Netlify Dev o estar desplegado en Netlify.' };
  }
  if (!response.ok) {
    return {
      ok: false,
      message: typeof body.error === 'string' ? body.error : 'No se pudo cargar el catálogo.'
    };
  }
  return {
    ok: true,
    games: Array.isArray(body.games) ? (body.games as OwnerCatalogGame[]) : [],
    items: Array.isArray(body.items) ? (body.items as OwnerCatalogItem[]) : []
  };
}

export async function searchCentralOneSkus(
  accessToken: string,
  query: string,
  fetchImpl: typeof fetch = fetch
): Promise<CentralOneSearchResult> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión.' };
  let response: Response;
  try {
    response = await fetchImpl(
      `/.netlify/functions/admin-catalog?q=${encodeURIComponent(query.trim())}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store'
      }
    );
  } catch {
    return { ok: false, message: 'No se pudo buscar en Central One.' };
  }

  const body = await readJsonSafe(response);
  if (!body) return { ok: false, message: 'Respuesta inválida del servidor.' };
  if (!response.ok) {
    return {
      ok: false,
      message: typeof body.error === 'string' ? body.error : 'No se pudo buscar en Central One.'
    };
  }
  return {
    ok: true,
    matches: Array.isArray(body.matches) ? (body.matches as CentralOneSearchItem[]) : []
  };
}

export async function submitOwnerCatalogAction(
  accessToken: string,
  payload: OwnerCatalogMutationPayload,
  fetchImpl: typeof fetch = fetch
): Promise<OwnerCatalogMutationResult> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión.' };
  let response: Response;
  try {
    response = await fetchImpl('/.netlify/functions/admin-catalog', {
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
  if (!body) return { ok: false, message: 'Respuesta inválida del servidor.' };
  if (!response.ok) {
    return {
      ok: false,
      message: typeof body.error === 'string' ? body.error : 'No se pudo guardar el cambio.'
    };
  }
  return {
    ok: true,
    message: typeof body.message === 'string' ? body.message : 'Catálogo actualizado.'
  };
}
