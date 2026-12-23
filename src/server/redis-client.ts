export type RedisRestConfig = {
  url: string;
  token: string;
};

export type RedisClient = {
  getJson: <T>(key: string) => Promise<T | null>;
  setJson: (key: string, value: unknown, ttlSeconds: number) => Promise<boolean>;
  incrementWithTtl: (key: string, ttlSeconds: number) => Promise<number | null>;
  del?: (key: string) => Promise<boolean>;
};

export function readRedisConfig(env: Record<string, string | undefined>): RedisRestConfig | null {
  const url = env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, '') ?? '';
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim() ?? '';
  if (!url || !token) return null;
  if (!/^https?:\/\//i.test(url)) return null;
  return { url, token };
}

export function createRedisClient(
  config: RedisRestConfig,
  fetchImpl: typeof fetch = fetch
): RedisClient {
  const authHeaders = {
    Authorization: `Bearer ${config.token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json'
  };

  async function runCommand(command: (string | number)[]): Promise<unknown> {
    const response = await fetchImpl(config.url, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(command)
    });
    if (!response.ok) return undefined;
    const payload = (await response.json()) as { result?: unknown };
    return payload.result;
  }

  async function getJson<T>(key: string): Promise<T | null> {
    try {
      const result = await runCommand(['GET', key]);
      if (typeof result !== 'string' || !result) return null;
      return JSON.parse(result) as T;
    } catch {
      return null;
    }
  }

  async function setJson(key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
    const ex = Math.max(1, Math.floor(ttlSeconds));
    try {
      const result = await runCommand(['SET', key, JSON.stringify(value), 'EX', ex]);
      return result === 'OK';
    } catch {
      return false;
    }
  }

  async function incrementWithTtl(key: string, ttlSeconds: number): Promise<number | null> {
    const ex = Math.max(1, Math.floor(ttlSeconds));
    try {
      const response = await fetchImpl(`${config.url}/pipeline`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify([
          ['INCR', key],
          ['EXPIRE', key, ex, 'NX']
        ])
      });
      if (!response.ok) return null;
      const payload = (await response.json()) as unknown;
      if (!Array.isArray(payload) || !payload[0] || typeof payload[0] !== 'object') {
        return null;
      }
      const count = Number((payload[0] as { result?: unknown }).result);
      return Number.isFinite(count) && count > 0 ? count : null;
    } catch {
      return null;
    }
  }

  async function del(key: string): Promise<boolean> {
    try {
      const result = await runCommand(['DEL', key]);
      return typeof result === 'number';
    } catch {
      return false;
    }
  }

  return { getJson, setJson, incrementWithTtl, del };
}

export function createRedisClientFromEnv(
  env: Record<string, string | undefined> = process.env
): RedisClient | null {
  const config = readRedisConfig(env);
  return config ? createRedisClient(config) : null;
}
