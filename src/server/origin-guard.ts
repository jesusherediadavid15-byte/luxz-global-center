export type HeaderMap = Record<string, string | undefined>;

export type OriginCheckResult = {
  allowed: boolean;
  reason?: string;
};

export function getHeaderCaseInsensitive(headers: HeaderMap, name: string): string {
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower && typeof value === 'string') {
      return value;
    }
  }
  return '';
}

export function extractBearerToken(headers: HeaderMap): string | null {
  const auth = getHeaderCaseInsensitive(headers, 'authorization').trim();
  const match = auth.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function collectAllowedOrigins(
  headers: HeaderMap,
  env: Record<string, string | undefined> = {}
): Set<string> {
  const allowed = new Set<string>();

  const host = (
    getHeaderCaseInsensitive(headers, 'x-forwarded-host') ||
    getHeaderCaseInsensitive(headers, 'host')
  )
    .split(',')[0]
    ?.trim();

  if (host) {
    const protoRaw = getHeaderCaseInsensitive(headers, 'x-forwarded-proto').split(',')[0]?.trim();
    const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
    const preferredProto = protoRaw || (isLocal ? 'http' : 'https');
    const hostOrigin = normalizeOrigin(`${preferredProto}://${host}`);
    if (hostOrigin) allowed.add(hostOrigin);
    if (isLocal) {
      const alt = normalizeOrigin(`http://${host}`);
      if (alt) allowed.add(alt);
    }
  }

  for (const envUrl of [env.URL, env.DEPLOY_PRIME_URL, env.SITE_URL]) {
    if (envUrl) {
      const normalized = normalizeOrigin(envUrl);
      if (normalized) allowed.add(normalized);
    }
  }

  if (env.ALLOWED_ORIGINS) {
    for (const part of env.ALLOWED_ORIGINS.split(',')) {
      const normalized = normalizeOrigin(part);
      if (normalized) allowed.add(normalized);
    }
  }

  return allowed;
}

/**
 * Blocks cross-origin browser requests while permitting non-browser requests with no Origin header.
 */
export function validateRequestOrigin(
  headers: HeaderMap,
  env: Record<string, string | undefined> = {}
): OriginCheckResult {
  const rawOrigin = getHeaderCaseInsensitive(headers, 'origin').trim();
  if (!rawOrigin) {
    return { allowed: true };
  }

  const origin = normalizeOrigin(rawOrigin);
  if (!origin) {
    return { allowed: false, reason: 'Origen inválido.' };
  }

  const allowed = collectAllowedOrigins(headers, env);
  if (allowed.size === 0 || allowed.has(origin)) {
    return { allowed: true };
  }

  return { allowed: false, reason: 'Origen no permitido.' };
}
