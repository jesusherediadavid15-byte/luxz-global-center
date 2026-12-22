import { describe, expect, it, vi } from 'vitest';
import { createTtlCache } from '../src/server/ttl-cache.ts';

describe('server TTL cache', () => {
  it('returns cached value within TTL and expires afterwards', () => {
    let time = 1_000;
    const cache = createTtlCache<string>({ ttlMs: 5_000, now: () => time });

    expect(cache.get()).toBeNull();
    cache.set('catalog-v1');
    expect(cache.get()).toBe('catalog-v1');

    time = 5_999;
    expect(cache.get()).toBe('catalog-v1');

    time = 6_000;
    expect(cache.get()).toBeNull();
  });

  it('deduplicates concurrent in-flight loads and clears cleanly', async () => {
    let resolveLoader: ((value: string) => void) | null = null;
    const loader = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveLoader = resolve;
        })
    );
    const cache = createTtlCache<string>({ ttlMs: 10_000 });

    const p1 = cache.getOrLoad(loader);
    const p2 = cache.getOrLoad(loader);
    expect(loader).toHaveBeenCalledTimes(1);

    resolveLoader?.('shared');
    await expect(Promise.all([p1, p2])).resolves.toEqual(['shared', 'shared']);
    expect(cache.get()).toBe('shared');

    cache.clear();
    expect(cache.get()).toBeNull();
  });

  it('does not cache rejected promises', async () => {
    const cache = createTtlCache<string>({ ttlMs: 10_000 });
    const failing = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce('ok');

    await expect(cache.getOrLoad(failing)).rejects.toThrow('boom');
    expect(cache.get()).toBeNull();
    await expect(cache.getOrLoad(failing)).resolves.toBe('ok');
    expect(failing).toHaveBeenCalledTimes(2);
  });
});
