import {
  serviceHeaders,
  SupabaseAdminError,
  supabaseBaseUrl,
  type SupabaseAdminConfig
} from './supabase-http.ts';

async function readJsonSafe(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function readErrorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === 'object') {
    const msg = (body as Record<string, unknown>).message;
    if (typeof msg === 'string' && msg.trim()) return msg.trim();
  }
  return fallback;
}

export type DynamicCatalogGameRow = {
  id: string;
  name: string;
  logo: string;
  subtitle: string;
  player_field_label: string;
  is_active: boolean;
  sort_order: number;
  created_at?: string;
};

export type DynamicCatalogItemRow = {
  id: string;
  game_id: string;
  sku: string;
  name: string;
  item_group: string | null;
  is_active: boolean;
  sort_order: number;
  created_at?: string;
};

export type DynamicCatalogSnapshot = {
  games: DynamicCatalogGameRow[];
  items: DynamicCatalogItemRow[];
};

export type SaveDynamicGameInput = {
  id: string;
  name: string;
  logo: string;
  subtitle: string;
  playerFieldLabel: string;
  actorUserId: string;
};

export type AddDynamicItemInput = {
  gameId: string;
  sku: string;
  name: string;
  itemGroup: string | null;
};

function isMissingTableError(status: number, body: unknown): boolean {
  if (status === 404) return true;
  if (body && typeof body === 'object') {
    const code = (body as Record<string, unknown>).code;
    if (code === 'PGRST205' || code === '42P01') return true;
  }
  return false;
}

export async function listDynamicCatalog(
  config: SupabaseAdminConfig,
  options?: { includeInactive?: boolean; throwIfMissing?: boolean },
  fetchImpl: typeof fetch = fetch
): Promise<DynamicCatalogSnapshot> {
  const activeFilter = options?.includeInactive ? '' : '&is_active=eq.true';
  const headers = serviceHeaders(config.serviceRoleKey);
  const baseUrl = supabaseBaseUrl(config.url);

  const [gamesRes, itemsRes] = await Promise.all([
    fetchImpl(
      `${baseUrl}/rest/v1/catalog_games?select=id,name,logo,subtitle,player_field_label,is_active,sort_order,created_at${activeFilter}&order=sort_order.asc,created_at.asc&limit=100`,
      { headers }
    ),
    fetchImpl(
      `${baseUrl}/rest/v1/catalog_items?select=id,game_id,sku,name,item_group,is_active,sort_order,created_at${activeFilter}&order=sort_order.asc,created_at.asc&limit=500`,
      { headers }
    )
  ]);

  const [gamesBody, itemsBody] = await Promise.all([
    readJsonSafe(gamesRes),
    readJsonSafe(itemsRes)
  ]);

  if (!gamesRes.ok || !itemsRes.ok) {
    if (
      !options?.throwIfMissing &&
      (isMissingTableError(gamesRes.status, gamesBody) ||
        isMissingTableError(itemsRes.status, itemsBody))
    ) {
      return { games: [], items: [] };
    }
    const failing = !gamesRes.ok ? gamesRes : itemsRes;
    const failingBody = !gamesRes.ok ? gamesBody : itemsBody;
    throw new SupabaseAdminError(
      isMissingTableError(failing.status, failingBody)
        ? 'Falta ejecutar CATALOG_MANAGEMENT_MIGRATION.sql en Supabase.'
        : readErrorMessage(failingBody, 'No se pudo consultar el catálogo dinámico.'),
      isMissingTableError(failing.status, failingBody) ? 503 : failing.status
    );
  }

  return {
    games: Array.isArray(gamesBody) ? (gamesBody as DynamicCatalogGameRow[]) : [],
    items: Array.isArray(itemsBody) ? (itemsBody as DynamicCatalogItemRow[]) : []
  };
}

export async function saveDynamicGame(
  config: SupabaseAdminConfig,
  input: SaveDynamicGameInput,
  fetchImpl: typeof fetch = fetch
): Promise<DynamicCatalogGameRow> {
  const response = await fetchImpl(`${supabaseBaseUrl(config.url)}/rest/v1/catalog_games?on_conflict=id`, {
    method: 'POST',
    headers: {
      ...serviceHeaders(config.serviceRoleKey),
      Prefer: 'resolution=merge-duplicates,return=representation'
    },
    body: JSON.stringify({
      id: input.id,
      name: input.name,
      logo: input.logo,
      subtitle: input.subtitle,
      player_field_label: input.playerFieldLabel,
      is_active: true,
      created_by: input.actorUserId,
      updated_at: new Date().toISOString()
    })
  });

  const body = await readJsonSafe(response);
  if (!response.ok) {
    throw new SupabaseAdminError(
      isMissingTableError(response.status, body)
        ? 'Falta ejecutar CATALOG_MANAGEMENT_MIGRATION.sql en Supabase.'
        : readErrorMessage(body, 'No se pudo guardar el juego.'),
      isMissingTableError(response.status, body) ? 503 : response.status
    );
  }

  const row = Array.isArray(body) ? (body[0] as DynamicCatalogGameRow | undefined) : undefined;
  if (!row) {
    throw new SupabaseAdminError('Supabase no devolvió el juego guardado.', 502);
  }
  return row;
}

export async function toggleDynamicGame(
  config: SupabaseAdminConfig,
  gameId: string,
  isActive: boolean,
  fetchImpl: typeof fetch = fetch
): Promise<DynamicCatalogGameRow> {
  const response = await fetchImpl(
    `${supabaseBaseUrl(config.url)}/rest/v1/catalog_games?id=eq.${encodeURIComponent(gameId)}`,
    {
      method: 'PATCH',
      headers: {
        ...serviceHeaders(config.serviceRoleKey),
        Prefer: 'return=representation'
      },
      body: JSON.stringify({
        is_active: isActive,
        updated_at: new Date().toISOString()
      })
    }
  );

  const body = await readJsonSafe(response);
  if (!response.ok) {
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo actualizar el estado del juego.'),
      response.status
    );
  }
  const row = Array.isArray(body) ? (body[0] as DynamicCatalogGameRow | undefined) : undefined;
  if (!row) {
    throw new SupabaseAdminError('No se encontró ese juego.', 404);
  }
  return row;
}

export async function addDynamicCatalogItem(
  config: SupabaseAdminConfig,
  input: AddDynamicItemInput,
  fetchImpl: typeof fetch = fetch
): Promise<DynamicCatalogItemRow> {
  const response = await fetchImpl(`${supabaseBaseUrl(config.url)}/rest/v1/catalog_items`, {
    method: 'POST',
    headers: {
      ...serviceHeaders(config.serviceRoleKey),
      Prefer: 'return=representation'
    },
    body: JSON.stringify({
      game_id: input.gameId,
      sku: input.sku,
      name: input.name,
      item_group: input.itemGroup,
      is_active: true,
      updated_at: new Date().toISOString()
    })
  });

  const body = await readJsonSafe(response);
  if (!response.ok) {
    const isDuplicate = response.status === 409;
    throw new SupabaseAdminError(
      isDuplicate
        ? 'Ese SKU ya está agregado en el catálogo.'
        : isMissingTableError(response.status, body)
          ? 'Falta ejecutar CATALOG_MANAGEMENT_MIGRATION.sql en Supabase.'
          : readErrorMessage(body, 'No se pudo agregar el paquete.'),
      isMissingTableError(response.status, body) ? 503 : response.status
    );
  }

  const row = Array.isArray(body) ? (body[0] as DynamicCatalogItemRow | undefined) : undefined;
  if (!row) {
    throw new SupabaseAdminError('Supabase no devolvió el paquete guardado.', 502);
  }
  return row;
}

export async function deleteDynamicCatalogItem(
  config: SupabaseAdminConfig,
  itemId: string,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  const response = await fetchImpl(
    `${supabaseBaseUrl(config.url)}/rest/v1/catalog_items?id=eq.${encodeURIComponent(itemId)}`,
    {
      method: 'DELETE',
      headers: serviceHeaders(config.serviceRoleKey)
    }
  );
  if (!response.ok) {
    const body = await readJsonSafe(response);
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo eliminar el paquete.'),
      response.status
    );
  }
}

export async function recordCatalogAuditLog(
  config: SupabaseAdminConfig,
  entry: {
    actorUserId: string;
    action: string;
    targetType: string;
    targetId: string;
    metadata?: Record<string, unknown>;
  },
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  try {
    await fetchImpl(`${supabaseBaseUrl(config.url)}/rest/v1/admin_audit_logs`, {
      method: 'POST',
      headers: serviceHeaders(config.serviceRoleKey),
      body: JSON.stringify({
        actor_user_id: entry.actorUserId,
        action: entry.action,
        target_type: entry.targetType,
        target_id: entry.targetId,
        metadata: entry.metadata ?? {}
      })
    });
  } catch {
    // Audit logging should not break catalog updates if audit table is unavailable.
  }
}
