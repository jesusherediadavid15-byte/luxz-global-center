import { getHeaderCaseInsensitive, type HeaderMap } from './origin-guard.ts';
import type { RedisClient } from './redis-client.ts';

export type RateLimitOptions = {
  limit: number;
  windowSeconds: number;
  redis?: RedisClient | null;
  now?: () => number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  backend: 'redis' | 'memory';
};

type MemoryBucket = {
  count: number;
  expiresAt: number;
};

const defaultMemoryBuckets = new Map<string, MemoryBucket>();

export function clearMemoryRateLimits(): void {
  defaultMemoryBuckets.clear();
}

export function buildRateLimitKey(
  scope: string,
  headers: HeaderMap,
  userId?: string | null
): string {
  if (userId) return `lgc:rl:${scope}:u:${userId}`;
  const ip = (
    getHeaderCaseInsensitive(headers, 'x-nf-client-connection-ip') ||
    getHeaderCaseInsensitive(headers, 'x-forwarded-for')
  )
    .split(',')[0]
    ?.trim();
  return `lgc:rl:${scope}:ip:${ip || 'unknown'}`;
}

export async function checkRateLimit(
  key: string,
  options: RateLimitOptions,
  memoryStore: Map<string, MemoryBucket> = defaultMemoryBuckets
): Promise<RateLimitResult> {
  const limit = Math.max(1, Math.floor(options.limit));
  const windowSeconds = Math.max(1, Math.floor(options.windowSeconds));

  if (options.redis) {
    const count = await options.redis.incrementWithTtl(key, windowSeconds);
    if (count !== null) {
      return {
        allowed: count <= limit,
        remaining: Math.max(0, limit - count),
        retryAfterSeconds: count <= limit ? 0 : windowSeconds,
        backend: 'redis'
      };
    }
  }

  const nowMs = (options.now ?? (() => Date.now()))();
  const existing = memoryStore.get(key);
  if (!existing || nowMs >= existing.expiresAt) {
    memoryStore.set(key, { count: 1, expiresAt: nowMs + windowSeconds * 1000 });
    return {
      allowed: true,
      remaining: Math.max(0, limit - 1),
      retryAfterSeconds: 0,
      backend: 'memory'
    };
  }

  existing.count += 1;
  const retryAfterSeconds = Math.max(1, Math.ceil((existing.expiresAt - nowMs) / 1000));
  return {
    allowed: existing.count <= limit,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSeconds: existing.count <= limit ? 0 : retryAfterSeconds,
    backend: 'memory'
  };
}
