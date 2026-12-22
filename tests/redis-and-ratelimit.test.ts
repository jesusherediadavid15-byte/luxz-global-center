import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createRedisClient,
  readRedisConfig,
  type RedisClient
} from '../src/server/redis-client.ts';
import {
  buildRateLimitKey,
  checkRateLimit,
  clearMemoryRateLimits
} from '../src/server/rate-limiter.ts';
import { createSharedTtlCache } from '../src/server/shared-cache.ts';
import { handleVerifyBinanceDeposit } from '../src/server/verify-binance-deposit-service.ts';
import { handleCreatePayment } from '../src/server/create-payment-service.ts';

describe('Upstash Redis REST client, shared cache, and rate limiter', () => {
  beforeEach(() => {
    clearMemoryRateLimits();
  });

  it('reads Upstash Redis config safely and strips trailing slashes', () => {
    expect(readRedisConfig({})).toBeNull();
    expect(readRedisConfig({ UPSTASH_REDIS_REST_URL: 'https://r.upstash.io' })).toBeNull();
    expect(
      readRedisConfig({
        UPSTASH_REDIS_REST_URL: 'redis://invalid',
        UPSTASH_REDIS_REST_TOKEN: 'tok'
      })
    ).toBeNull();
    expect(
      readRedisConfig({
        UPSTASH_REDIS_REST_URL: 'https://demo.upstash.io///',
        UPSTASH_REDIS_REST_TOKEN: 'secret-tok'
      })
    ).toEqual({ url: 'https://demo.upstash.io', token: 'secret-tok' });
  });

  it('executes GET, SET, and pipeline INCR+EXPIRE and fails open on errors', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ result: JSON.stringify({ ok: true }) }))
      .mockResolvedValueOnce(Response.json({ result: 'OK' }))
      .mockResolvedValueOnce(Response.json([{ result: 3 }, { result: 1 }]))
      .mockRejectedValueOnce(new Error('network down'));

    const redis = createRedisClient(
      { url: 'https://demo.upstash.io', token: 'tok' },
      mockFetch as typeof fetch
    );

    await expect(redis.getJson<{ ok: boolean }>('k1')).resolves.toEqual({ ok: true });
    await expect(redis.setJson('k1', { ok: true }, 120)).resolves.toBe(true);
    await expect(redis.incrementWithTtl('rl:1', 60)).resolves.toBe(3);
    await expect(redis.getJson('k1')).resolves.toBeNull();
  });

  it('serves L1 hits, populates from L2 Redis on cold start, and writes back on miss', async () => {
    const redis: RedisClient = {
      getJson: vi.fn().mockResolvedValueOnce({ source: 'redis' }).mockResolvedValueOnce(null),
      setJson: vi.fn().mockResolvedValue(true),
      incrementWithTtl: vi.fn().mockResolvedValue(1)
    };
    const loader = vi.fn().mockResolvedValue({ source: 'origin' });

    const cache1 = createSharedTtlCache<{ source: string }>({ key: 'test:key', ttlMs: 60_000 });
    await expect(cache1.getOrLoad(loader, redis)).resolves.toEqual({ source: 'redis' });
    expect(loader).not.toHaveBeenCalled();

    // L1 hit skips both Redis and loader
    await expect(cache1.getOrLoad(loader, redis)).resolves.toEqual({ source: 'redis' });
    expect(redis.getJson).toHaveBeenCalledTimes(1);

    // Cold instance + Redis miss triggers loader and writes L2
    const cache2 = createSharedTtlCache<{ source: string }>({ key: 'test:key', ttlMs: 60_000 });
    await expect(cache2.getOrLoad(loader, redis)).resolves.toEqual({ source: 'origin' });
    expect(loader).toHaveBeenCalledTimes(1);
    expect(redis.setJson).toHaveBeenCalledWith('test:key', { source: 'origin' }, 60);
  });

  it('enforces rate limit with Redis and falls back to memory when Redis is absent/down', async () => {
    const redis: RedisClient = {
      getJson: vi.fn(),
      setJson: vi.fn(),
      incrementWithTtl: vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(3)
    };

    const r1 = await checkRateLimit('lgc:rl:test:u1', { limit: 2, windowSeconds: 60, redis });
    expect(r1).toMatchObject({ allowed: true, remaining: 1, backend: 'redis' });
    const r2 = await checkRateLimit('lgc:rl:test:u1', { limit: 2, windowSeconds: 60, redis });
    expect(r2).toMatchObject({ allowed: false, remaining: 0, retryAfterSeconds: 60, backend: 'redis' });

    // Memory fallback
    const key = buildRateLimitKey('scope', { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' });
    expect(key).toBe('lgc:rl:scope:ip:203.0.113.5');
    expect((await checkRateLimit(key, { limit: 1, windowSeconds: 30 })).allowed).toBe(true);
    const blocked = await checkRateLimit(key, { limit: 1, windowSeconds: 30 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.backend).toBe('memory');
  });

  it('returns 429 with Retry-After in verify-binance-deposit and create-payment when limited', async () => {
    const blockedRateLimit = vi.fn().mockResolvedValue({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 45,
      backend: 'redis' as const
    });

    const verifyRes = await handleVerifyBinanceDeposit(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({ depositCode: 'LXZ-A1B2C3D4E5' })
      },
      {
        binance: { apiKey: 'k', apiSecret: 's' },
        supabase: { url: 'https://example.supabase.co', publishableKey: 'p', serviceRoleKey: 'sr' }
      },
      {
        verifyUserToken: vi.fn().mockResolvedValue({ id: 'rl-user', email: 'u@example.com' }),
        findDeposit: vi.fn(),
        fetchTransactions: vi.fn(),
        approveDeposit: vi.fn(),
        rateLimit: blockedRateLimit
      }
    );
    expect(verifyRes.statusCode).toBe(429);
    expect(verifyRes.headers['Retry-After']).toBe('45');

    const payRes = await handleCreatePayment(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({
          idempotencyKey: 'lgc_12345678-1234-1234-1234-1234567890ab',
          items: [{ sku: 'C1-1VV8KDEM', playerData: { ffUid: '1' } }]
        })
      },
      {
        centralOneApiKey: 'c1',
        marginPercent: 3,
        supabase: { url: 'https://example.supabase.co', publishableKey: 'p', serviceRoleKey: 'sr' }
      },
      {
        verifyUserToken: vi.fn().mockResolvedValue({ id: 'rl-user', email: 'u@example.com' }),
        fetchCatalog: vi.fn(),
        executePurchase: vi.fn(),
        rateLimit: blockedRateLimit
      }
    );
    expect(payRes.statusCode).toBe(429);
    expect(payRes.headers['Retry-After']).toBe('45');
  });
});
