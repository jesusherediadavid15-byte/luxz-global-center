import {
  DEFAULT_SITE_THEME,
  SITE_BACKGROUNDS_BUCKET,
  normalizeSiteThemeRow,
  type SiteThemeConfig
} from './site-theme-types.ts';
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
    const record = body as Record<string, unknown>;
    const msg = record.message ?? record.error;
    if (typeof msg === 'string' && msg.trim()) return msg.trim();
  }
  return fallback;
}

function isMissingTableError(status: number, body: unknown): boolean {
  if (status === 404) return true;
  if (body && typeof body === 'object') {
    const code = (body as Record<string, unknown>).code;
    if (code === 'PGRST205' || code === '42P01') return true;
  }
  return false;
}

function isMissingBucketError(status: number, body: unknown): boolean {
  if (status === 404) return true;
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    const text = `${String(record.message ?? '')} ${String(record.error ?? '')}`.toLowerCase();
    if (text.includes('bucket') && text.includes('not found')) return true;
  }
  return false;
}

export type SaveSiteThemeInput = {
  defaultTheme: SiteThemeConfig['defaultTheme'];
  backgroundType: SiteThemeConfig['backgroundType'];
  backgroundColor: string | null;
  backgroundImageUrl: string | null;
  backgroundOverlay: number;
  snowEnabled: boolean;
  actorUserId: string;
};

export async function fetchSiteThemeSetting(
  config: SupabaseAdminConfig,
  options?: { throwIfMissing?: boolean },
  fetchImpl: typeof fetch = fetch
): Promise<SiteThemeConfig> {
  const response = await fetchImpl(
    `${supabaseBaseUrl(config.url)}/rest/v1/site_settings?id=eq.default&select=default_theme,background_type,background_color,background_image_url,background_overlay,snow_enabled,updated_at&limit=1`,
    {
      method: 'GET',
      headers: serviceHeaders(config.serviceRoleKey)
    }
  );

  if (!response.ok) {
    const body = await readJsonSafe(response);
    if (isMissingTableError(response.status, body)) {
      if (options?.throwIfMissing) {
        throw new SupabaseAdminError('Falta ejecutar SITE_THEME_MIGRATION.sql en Supabase.', 503);
      }
      return { ...DEFAULT_SITE_THEME };
    }
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo cargar la apariencia del sitio.'),
      response.status
    );
  }

  const body = (await readJsonSafe(response)) as unknown;
  const row = Array.isArray(body) ? body[0] : body;
  return normalizeSiteThemeRow(row);
}

export async function saveSiteThemeSetting(
  config: SupabaseAdminConfig,
  input: SaveSiteThemeInput,
  fetchImpl: typeof fetch = fetch
): Promise<SiteThemeConfig> {
  const response = await fetchImpl(`${supabaseBaseUrl(config.url)}/rest/v1/site_settings`, {
    method: 'POST',
    headers: {
      ...serviceHeaders(config.serviceRoleKey),
      Prefer: 'resolution=merge-duplicates,return=representation'
    },
    body: JSON.stringify({
      id: 'default',
      default_theme: input.defaultTheme,
      background_type: input.backgroundType,
      background_color: input.backgroundColor,
      background_image_url: input.backgroundImageUrl,
      background_overlay: input.backgroundOverlay,
      snow_enabled: input.snowEnabled,
      updated_by: input.actorUserId,
      updated_at: new Date().toISOString()
    })
  });

  if (!response.ok) {
    const body = await readJsonSafe(response);
    if (isMissingTableError(response.status, body)) {
      throw new SupabaseAdminError('Falta ejecutar SITE_THEME_MIGRATION.sql en Supabase.', 503);
    }
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo guardar la apariencia del sitio.'),
      response.status
    );
  }

  const body = (await readJsonSafe(response)) as unknown;
  const row = Array.isArray(body) ? body[0] : body;
  return normalizeSiteThemeRow(row);
}

export async function uploadSiteBackgroundImage(
  config: SupabaseAdminConfig,
  input: { bytes: Uint8Array; contentType: string; ext: string },
  fetchImpl: typeof fetch = fetch
): Promise<{ objectPath: string; publicUrl: string }> {
  const baseUrl = supabaseBaseUrl(config.url);
  const objectPath = `bg-${Date.now()}-${crypto.randomUUID()}.${input.ext}`;

  const response = await fetchImpl(
    `${baseUrl}/storage/v1/object/${SITE_BACKGROUNDS_BUCKET}/${objectPath}`,
    {
      method: 'POST',
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
        'Content-Type': input.contentType,
        'x-upsert': 'false',
        'cache-control': '31536000'
      },
      body: new Uint8Array(input.bytes)
    }
  );

  if (!response.ok) {
    const body = await readJsonSafe(response);
    if (isMissingBucketError(response.status, body)) {
      throw new SupabaseAdminError(
        'Falta ejecutar SITE_THEME_MIGRATION.sql en Supabase (bucket site-backgrounds).',
        503
      );
    }
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo subir la imagen de fondo.'),
      response.status
    );
  }

  return {
    objectPath,
    publicUrl: `${baseUrl}/storage/v1/object/public/${SITE_BACKGROUNDS_BUCKET}/${objectPath}`
  };
}

export async function recordSiteThemeAuditLog(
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
        target_type: 'site_settings',
        target_id: entry.targetId,
        metadata: entry.metadata ?? {}
      })
    });
  } catch {
    // Audit logging should not block theme updates if audit table is unavailable.
  }
}
