export type SupabaseAdminConfig = {
  url: string;
  publishableKey: string;
  serviceRoleKey: string;
};

export type VerifiedSupabaseUser = {
  id: string;
  email: string | null;
};

export class SupabaseAdminError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = 'SupabaseAdminError';
    this.status = status;
  }
}

export function supabaseBaseUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

export function serviceHeaders(serviceRoleKey: string): Record<string, string> {
  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    Accept: 'application/json',
    'Content-Type': 'application/json'
  };
}

export async function verifySupabaseUserToken(
  config: SupabaseAdminConfig,
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<VerifiedSupabaseUser | null> {
  const response = await fetchImpl(`${supabaseBaseUrl(config.url)}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: config.publishableKey,
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json'
    }
  });

  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) {
    throw new SupabaseAdminError('No se pudo verificar la sesión en Supabase', response.status);
  }

  const payload = (await response.json()) as { id?: unknown; email?: unknown };
  if (typeof payload.id !== 'string' || !payload.id) return null;

  return {
    id: payload.id,
    email: typeof payload.email === 'string' ? payload.email : null
  };
}

export async function callSupabaseRpc<T>(
  config: SupabaseAdminConfig,
  rpcName: string,
  body: Record<string, unknown>,
  options: {
    defaultError: string;
    mapErrorStatus?: (message: string, code: unknown, fallbackStatus: number) => number;
    unexpectedRowError?: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<T> {
  const response = await fetchImpl(`${supabaseBaseUrl(config.url)}/rest/v1/rpc/${rpcName}`, {
    method: 'POST',
    headers: serviceHeaders(config.serviceRoleKey),
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    let message = options.defaultError;
    let status = response.status;
    try {
      const err = (await response.json()) as { code?: unknown; message?: unknown };
      if (typeof err.message === 'string' && err.message.trim()) {
        message = err.message.trim();
      }
      if (options.mapErrorStatus) {
        status = options.mapErrorStatus(message, err.code, response.status);
      } else if (err.code === '23505') {
        status = 409;
      }
    } catch {
      // Keep default error message
    }
    throw new SupabaseAdminError(message, status);
  }

  const payload = (await response.json()) as unknown;
  const row = Array.isArray(payload) ? payload[0] : payload;
  if (!row || typeof row !== 'object') {
    throw new SupabaseAdminError(options.unexpectedRowError ?? 'Respuesta inesperada de Supabase.');
  }
  return row as T;
}
