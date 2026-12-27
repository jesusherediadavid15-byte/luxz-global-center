import {
  DEFAULT_GEMS_SNAPSHOT,
  normalizeGemSettingsRow,
  normalizeSkuGemRuleRow,
  type GemSettingsConfig,
  type GemsSnapshot,
  type SkuGemRule
} from './gems-types.ts';
import {
  SupabaseAdminError,
  callSupabaseRpc,
  serviceHeaders,
  supabaseBaseUrl,
  type SupabaseAdminConfig
} from './supabase-http.ts';

const MISSING_MIGRATION_MESSAGE =
  'Falta ejecutar LUXZ_GEMS_SYSTEM_MIGRATION.sql en Supabase.';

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

function isMissingSchemaError(status: number, body: unknown): boolean {
  if (status === 404) return true;
  if (body && typeof body === 'object') {
    const code = String((body as Record<string, unknown>).code ?? '');
    if (code === 'PGRST205' || code === 'PGRST204' || code === '42P01' || code === '42703') {
      return true;
    }
  }
  return false;
}

export type RedeemGemOrderItemPayload = {
  sku: string;
  game_name: string;
  product_name: string;
  gems_cost: number;
  player_data: Record<string, string>;
};

export async function fetchGemsSnapshot(
  config: SupabaseAdminConfig,
  options?: { throwIfMissing?: boolean },
  fetchImpl: typeof fetch = fetch
): Promise<GemsSnapshot> {
  const baseUrl = supabaseBaseUrl(config.url);
  const headers = serviceHeaders(config.serviceRoleKey);

  const [settingsRes, rulesRes] = await Promise.all([
    fetchImpl(
      `${baseUrl}/rest/v1/gem_settings?id=eq.default&select=gems_per_usdt,updated_at&limit=1`,
      { method: 'GET', headers }
    ),
    fetchImpl(
      `${baseUrl}/rest/v1/sku_gem_rules?select=sku,bonus_gems,redeem_enabled,redeem_gems_override,updated_at&order=sku.asc&limit=500`,
      { method: 'GET', headers }
    )
  ]);

  if (!settingsRes.ok || !rulesRes.ok) {
    const badRes = !settingsRes.ok ? settingsRes : rulesRes;
    const body = await readJsonSafe(badRes);
    if (isMissingSchemaError(badRes.status, body)) {
      if (options?.throwIfMissing) {
        throw new SupabaseAdminError(MISSING_MIGRATION_MESSAGE, 503);
      }
      return { settings: { ...DEFAULT_GEMS_SNAPSHOT.settings }, rules: [] };
    }
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo cargar la configuración de Luxz Gemas.'),
      badRes.status
    );
  }

  const settingsBody = (await readJsonSafe(settingsRes)) as unknown;
  const settingsRow = Array.isArray(settingsBody) ? settingsBody[0] : settingsBody;
  const rulesBody = (await readJsonSafe(rulesRes)) as unknown;
  const rules: SkuGemRule[] = [];
  if (Array.isArray(rulesBody)) {
    for (const row of rulesBody) {
      const normalized = normalizeSkuGemRuleRow(row);
      if (normalized) rules.push(normalized);
    }
  }

  return {
    settings: normalizeGemSettingsRow(settingsRow),
    rules
  };
}

export async function saveGemSettings(
  config: SupabaseAdminConfig,
  input: { gemsPerUsdt: number; actorUserId: string },
  fetchImpl: typeof fetch = fetch
): Promise<GemSettingsConfig> {
  const response = await fetchImpl(`${supabaseBaseUrl(config.url)}/rest/v1/gem_settings`, {
    method: 'POST',
    headers: {
      ...serviceHeaders(config.serviceRoleKey),
      Prefer: 'resolution=merge-duplicates,return=representation'
    },
    body: JSON.stringify({
      id: 'default',
      gems_per_usdt: input.gemsPerUsdt,
      updated_by: input.actorUserId,
      updated_at: new Date().toISOString()
    })
  });

  if (!response.ok) {
    const body = await readJsonSafe(response);
    if (isMissingSchemaError(response.status, body)) {
      throw new SupabaseAdminError(MISSING_MIGRATION_MESSAGE, 503);
    }
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo guardar la tasa global de Luxz Gemas.'),
      response.status
    );
  }

  const body = (await readJsonSafe(response)) as unknown;
  const row = Array.isArray(body) ? body[0] : body;
  return normalizeGemSettingsRow(row);
}

export async function saveSkuGemRule(
  config: SupabaseAdminConfig,
  input: {
    sku: string;
    bonusGems: number;
    redeemEnabled: boolean;
    redeemGemsOverride: number | null;
    actorUserId: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<SkuGemRule> {
  const response = await fetchImpl(`${supabaseBaseUrl(config.url)}/rest/v1/sku_gem_rules`, {
    method: 'POST',
    headers: {
      ...serviceHeaders(config.serviceRoleKey),
      Prefer: 'resolution=merge-duplicates,return=representation'
    },
    body: JSON.stringify({
      sku: input.sku,
      bonus_gems: input.bonusGems,
      redeem_enabled: input.redeemEnabled,
      redeem_gems_override: input.redeemGemsOverride,
      updated_by: input.actorUserId,
      updated_at: new Date().toISOString()
    })
  });

  if (!response.ok) {
    const body = await readJsonSafe(response);
    if (isMissingSchemaError(response.status, body)) {
      throw new SupabaseAdminError(MISSING_MIGRATION_MESSAGE, 503);
    }
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo guardar la regla de gemas para este SKU.'),
      response.status
    );
  }

  const body = (await readJsonSafe(response)) as unknown;
  const row = Array.isArray(body) ? body[0] : body;
  const normalized = normalizeSkuGemRuleRow(row);
  if (!normalized) {
    throw new SupabaseAdminError('Supabase devolvió una regla de gemas inválida.', 502);
  }
  return normalized;
}

export async function deleteSkuGemRule(
  config: SupabaseAdminConfig,
  sku: string,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  const response = await fetchImpl(
    `${supabaseBaseUrl(config.url)}/rest/v1/sku_gem_rules?sku=eq.${encodeURIComponent(sku)}`,
    {
      method: 'DELETE',
      headers: serviceHeaders(config.serviceRoleKey)
    }
  );
  if (!response.ok) {
    const body = await readJsonSafe(response);
    if (isMissingSchemaError(response.status, body)) {
      throw new SupabaseAdminError(MISSING_MIGRATION_MESSAGE, 503);
    }
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo eliminar la regla de gemas.'),
      response.status
    );
  }
}

export async function executeGemsRedemption(
  config: SupabaseAdminConfig,
  input: {
    userId: string;
    idempotencyKey: string;
    items: RedeemGemOrderItemPayload[];
  },
  fetchImpl: typeof fetch = fetch
): Promise<{
  order_ids: string[];
  total_gems: number;
  item_count: number;
  balance_after: number;
  already_processed: boolean;
}> {
  return callSupabaseRpc(
    config,
    'redeem_with_gems',
    {
      p_user_id: input.userId,
      p_idempotency_key: input.idempotencyKey,
      p_items: input.items
    },
    {
      defaultError: 'No se pudo procesar el canje con Luxz Gemas.',
      unexpectedRowError: 'Respuesta inesperada al procesar el canje.',
      mapErrorStatus: (message, code, fallback) => {
        if (code === '42883' || code === 'PGRST202' || /redeem_with_gems/i.test(message)) {
          return 503;
        }
        if (code === '23505' || /insuficiente/i.test(message)) {
          return 409;
        }
        return fallback;
      }
    },
    fetchImpl
  );
}

export async function recordGemsAuditLog(
  config: SupabaseAdminConfig,
  entry: {
    actorUserId: string;
    action: string;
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
        target_type: 'luxz_gems',
        target_id: entry.targetId,
        metadata: entry.metadata ?? {}
      })
    });
  } catch {
    // Best-effort audit logging.
  }
}
