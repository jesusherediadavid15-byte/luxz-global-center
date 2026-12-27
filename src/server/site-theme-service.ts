import {
  extractBearerToken,
  validateRequestOrigin,
  type HeaderMap
} from './origin-guard.ts';
import { buildRateLimitKey, checkRateLimit } from './rate-limiter.ts';
import { createRedisClientFromEnv, type RedisClient } from './redis-client.ts';
import { createSharedTtlCache } from './shared-cache.ts';
import {
  DEFAULT_SITE_THEME,
  MAX_BACKGROUND_IMAGE_BYTES,
  clampBackgroundOverlay,
  detectUploadedImageFormat,
  isSiteBackgroundType,
  isSiteThemeMode,
  normalizeBackgroundImageUrl,
  normalizeHexColor,
  type SiteThemeConfig
} from './site-theme-types.ts';
import {
  SupabaseAdminError,
  getAdminRole,
  verifySupabaseUserToken,
  type SupabaseAdminConfig
} from './supabase-admin-service.ts';
import {
  fetchSiteThemeSetting,
  recordSiteThemeAuditLog,
  saveSiteThemeSetting,
  uploadSiteBackgroundImage
} from './supabase-site-theme-repo.ts';

const SITE_THEME_CACHE_KEY = 'lgc:site:theme:v1';
const SITE_THEME_CACHE_TTL_MS = 60_000;

export type UploadedBackgroundFile = {
  name: string;
  type: string;
  bytes: Uint8Array;
};

export type PublicSiteThemeRequest = {
  httpMethod: string;
};

export type AdminSiteThemeRequest = {
  httpMethod: string;
  headers: HeaderMap;
  body?: string | null;
  uploadedFile?: UploadedBackgroundFile | null;
};

export type SiteThemeResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
};

export type SiteThemeEnv = {
  supabase: SupabaseAdminConfig | null;
  originEnv?: Record<string, string | undefined>;
  redis?: RedisClient | null;
};

export type PublicSiteThemeDeps = {
  fetchTheme: typeof fetchSiteThemeSetting;
};

export type AdminSiteThemeDeps = {
  verifyUserToken: typeof verifySupabaseUserToken;
  getRole: typeof getAdminRole;
  fetchTheme: typeof fetchSiteThemeSetting;
  saveTheme: typeof saveSiteThemeSetting;
  uploadBackground: typeof uploadSiteBackgroundImage;
  recordAudit: typeof recordSiteThemeAuditLog;
  invalidateCache: (redis?: RedisClient | null) => Promise<void>;
  rateLimit?: typeof checkRateLimit;
};

const defaultSiteThemeCache = createSharedTtlCache<SiteThemeConfig>({
  key: SITE_THEME_CACHE_KEY,
  ttlMs: SITE_THEME_CACHE_TTL_MS
});

export function clearSiteThemeCache(): void {
  defaultSiteThemeCache.clear();
}

export async function invalidateSiteThemeCache(
  redis: RedisClient | null = createRedisClientFromEnv()
): Promise<void> {
  defaultSiteThemeCache.clear();
  if (redis?.del) {
    try {
      await redis.del(SITE_THEME_CACHE_KEY);
    } catch {
      // Best-effort cache invalidation.
    }
  }
}

const defaultPublicDeps: PublicSiteThemeDeps = {
  fetchTheme: fetchSiteThemeSetting
};

const defaultAdminDeps: AdminSiteThemeDeps = {
  verifyUserToken: verifySupabaseUserToken,
  getRole: getAdminRole,
  fetchTheme: fetchSiteThemeSetting,
  saveTheme: saveSiteThemeSetting,
  uploadBackground: uploadSiteBackgroundImage,
  recordAudit: recordSiteThemeAuditLog,
  invalidateCache: invalidateSiteThemeCache
};

const NO_STORE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function respond(
  statusCode: number,
  payload: unknown,
  headers: Record<string, string> = NO_STORE_HEADERS
): SiteThemeResponse {
  return {
    statusCode,
    headers,
    body: JSON.stringify(payload)
  };
}

export function readSiteThemeEnv(env: Record<string, string | undefined>): SiteThemeEnv {
  const url = env.SUPABASE_URL?.trim() ?? '';
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';

  return {
    supabase:
      url && publishableKey && serviceRoleKey ? { url, publishableKey, serviceRoleKey } : null,
    originEnv: {
      URL: env.URL,
      DEPLOY_PRIME_URL: env.DEPLOY_PRIME_URL,
      SITE_URL: env.SITE_URL,
      ALLOWED_ORIGINS: env.ALLOWED_ORIGINS
    },
    redis: createRedisClientFromEnv(env)
  };
}

export async function handlePublicSiteThemeRequest(
  request: PublicSiteThemeRequest,
  env: SiteThemeEnv,
  deps: PublicSiteThemeDeps = defaultPublicDeps
): Promise<SiteThemeResponse> {
  if (request.httpMethod !== 'GET') {
    return respond(405, { error: 'Método no permitido' }, { ...NO_STORE_HEADERS, Allow: 'GET' });
  }

  if (!env.supabase) {
    return respond(200, { ...DEFAULT_SITE_THEME });
  }

  try {
    const theme = await defaultSiteThemeCache.getOrLoad(
      () => deps.fetchTheme(env.supabase as SupabaseAdminConfig, { throwIfMissing: false }),
      env.redis
    );
    return respond(200, theme, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=60, s-maxage=60'
    });
  } catch {
    return respond(502, { error: 'No se pudo cargar la apariencia del sitio.' });
  }
}

function parseSaveThemeBody(parsed: Record<string, unknown>):
  | {
      ok: true;
      data: {
        defaultTheme: SiteThemeConfig['defaultTheme'];
        backgroundType: SiteThemeConfig['backgroundType'];
        backgroundColor: string | null;
        backgroundImageUrl: string | null;
        backgroundOverlay: number;
        snowEnabled: boolean;
      };
    }
  | { ok: false; error: string } {
  if (!isSiteThemeMode(parsed.defaultTheme)) {
    return { ok: false, error: 'Tema por defecto inválido (usa dark o light).' };
  }
  if (!isSiteBackgroundType(parsed.backgroundType)) {
    return { ok: false, error: 'Tipo de fondo inválido (default, color o image).' };
  }

  let backgroundColor: string | null = null;
  if (parsed.backgroundType === 'color') {
    backgroundColor = normalizeHexColor(parsed.backgroundColor);
    if (!backgroundColor) {
      return { ok: false, error: 'Color de fondo inválido. Usa formato hexadecimal #RRGGBB.' };
    }
  }

  let backgroundImageUrl: string | null = null;
  if (parsed.backgroundType === 'image') {
    backgroundImageUrl = normalizeBackgroundImageUrl(parsed.backgroundImageUrl);
    if (!backgroundImageUrl) {
      return { ok: false, error: 'Sube una imagen válida o proporciona una URL https:// segura.' };
    }
  }

  const backgroundOverlay = clampBackgroundOverlay(parsed.backgroundOverlay);
  const snowEnabled =
    typeof parsed.snowEnabled === 'boolean' ? parsed.snowEnabled : DEFAULT_SITE_THEME.snowEnabled;

  return {
    ok: true,
    data: {
      defaultTheme: parsed.defaultTheme,
      backgroundType: parsed.backgroundType,
      backgroundColor,
      backgroundImageUrl,
      backgroundOverlay,
      snowEnabled
    }
  };
}

export async function handleAdminSiteThemeRequest(
  request: AdminSiteThemeRequest,
  env: SiteThemeEnv,
  deps: AdminSiteThemeDeps = defaultAdminDeps
): Promise<SiteThemeResponse> {
  if (request.httpMethod !== 'GET' && request.httpMethod !== 'POST') {
    return respond(
      405,
      { error: 'Método no permitido.' },
      { ...NO_STORE_HEADERS, Allow: 'GET, POST' }
    );
  }

  const originCheck = validateRequestOrigin(request.headers, env.originEnv);
  if (!originCheck.allowed) {
    return respond(403, { error: originCheck.reason ?? 'Origen no permitido.' });
  }

  if (!env.supabase) {
    return respond(503, { error: 'La gestión de apariencia no está configurada en el servidor.' });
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
    if (role !== 'admin' && role !== 'owner') {
      return respond(403, { error: 'No tienes permisos de administrador.' });
    }

    if (request.httpMethod === 'GET') {
      const theme = await deps.fetchTheme(env.supabase, { throwIfMissing: false });
      return respond(200, { role, theme });
    }

    const rateLimiter = deps.rateLimit ?? checkRateLimit;
    const rl = await rateLimiter(buildRateLimitKey('admin-theme', request.headers, user.id), {
      limit: 20,
      windowSeconds: 60,
      redis: env.redis
    });
    if (!rl.allowed) {
      return respond(
        429,
        { error: `Demasiadas operaciones seguidas. Espera ${rl.retryAfterSeconds} segundos.` },
        { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSeconds) }
      );
    }

    if (request.uploadedFile) {
      const { bytes } = request.uploadedFile;
      if (!bytes || bytes.length === 0) {
        return respond(400, { error: 'Selecciona una imagen válida.' });
      }
      if (bytes.length > MAX_BACKGROUND_IMAGE_BYTES) {
        return respond(413, { error: 'La imagen supera el tamaño máximo permitido de 5 MB.' });
      }
      const detected = detectUploadedImageFormat(bytes);
      if (!detected) {
        return respond(400, {
          error: 'Formato no permitido. Usa una imagen JPEG, PNG, WebP o AVIF.'
        });
      }

      const uploaded = await deps.uploadBackground(env.supabase, {
        bytes,
        contentType: detected.contentType,
        ext: detected.ext
      });
      await deps.recordAudit(env.supabase, {
        actorUserId: user.id,
        action: 'upload_site_background',
        targetId: uploaded.objectPath,
        metadata: { contentType: detected.contentType, sizeBytes: bytes.length }
      });

      return respond(200, {
        ok: true,
        imageUrl: uploaded.publicUrl,
        message: 'Imagen subida. Guarda la apariencia para aplicarla a todo el sitio.'
      });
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

    if (parsed.action === 'save_theme') {
      const validated = parseSaveThemeBody(parsed);
      if (!validated.ok) {
        return respond(400, { error: validated.error });
      }
      const theme = await deps.saveTheme(env.supabase, {
        ...validated.data,
        actorUserId: user.id
      });
      await deps.recordAudit(env.supabase, {
        actorUserId: user.id,
        action: 'update_site_theme',
        targetId: 'default',
        metadata: validated.data
      });
      await deps.invalidateCache(env.redis);
      return respond(200, {
        ok: true,
        theme,
        message: 'Apariencia del sitio guardada.'
      });
    }

    if (parsed.action === 'reset_theme') {
      const theme = await deps.saveTheme(env.supabase, {
        defaultTheme: DEFAULT_SITE_THEME.defaultTheme,
        backgroundType: DEFAULT_SITE_THEME.backgroundType,
        backgroundColor: null,
        backgroundImageUrl: null,
        backgroundOverlay: DEFAULT_SITE_THEME.backgroundOverlay,
        snowEnabled: DEFAULT_SITE_THEME.snowEnabled,
        actorUserId: user.id
      });
      await deps.recordAudit(env.supabase, {
        actorUserId: user.id,
        action: 'reset_site_theme',
        targetId: 'default'
      });
      await deps.invalidateCache(env.redis);
      return respond(200, {
        ok: true,
        theme,
        message: 'Apariencia restaurada a los valores predeterminados.'
      });
    }

    return respond(400, { error: 'Acción de apariencia no reconocida.' });
  } catch (error) {
    if (error instanceof SupabaseAdminError) {
      if (error.status === 403 || error.status === 409 || error.status === 503) {
        return respond(error.status, { error: error.message });
      }
    }
    return respond(502, { error: 'No se pudo completar la operación de apariencia.' });
  }
}
