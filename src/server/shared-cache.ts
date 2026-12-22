import type { RedisClient } from './redis-client.ts';
import { createTtlCache } from './ttl-cache.ts';

export type SharedTtlCacheOptions = {
  key: string;
  ttlMs: number;
  now?: () => number;
};

export type SharedTtlCache<T> = {
  getOrLoad: (loader: () => Promise<T>, redis?: RedisClient | null) => Promise<T>;
  clear: () => void;
};

/**
 * Two-tier TTL cache: L1 in-memory per serverless instance, L2 optional Upstash Redis REST.
 * Falls back cleanly to L1 + loader when Redis is not configured or temporarily unreachable.
 */
export function createSharedTtlCache<T>(options: SharedTtlCacheOptions): SharedTtlCache<T> {
  const local = createTtlCache<T>({ ttlMs: options.ttlMs, now: options.now });
  const ttlSeconds = Math.max(1, Math.ceil(options.ttlMs / 1000));

  async function getOrLoad(
    loader: () => Promise<T>,
    redis?: RedisClient | null
  ): Promise<T> {
    const l1Hit = local.get();
    if (l1Hit !== null) return l1Hit;

    return local.getOrLoad(async () => {
      if (redis) {
        const l2Hit = await redis.getJson<T>(options.key);
        if (l2Hit !== null) return l2Hit;
      }

      const fresh = await loader();
      if (redis) {
        await redis.setJson(options.key, fresh, ttlSeconds);
      }
      return fresh;
    });
  }

  return {
    getOrLoad,
    clear: () => local.clear()
  };
}
