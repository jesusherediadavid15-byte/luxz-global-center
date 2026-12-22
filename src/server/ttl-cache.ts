export type TtlCacheOptions = {
  ttlMs: number;
  now?: () => number;
};

export type TtlCache<T> = {
  get: () => T | null;
  set: (value: T) => void;
  clear: () => void;
  getOrLoad: (loader: () => Promise<T>) => Promise<T>;
};

export function createTtlCache<T>(options: TtlCacheOptions): TtlCache<T> {
  const ttlMs = Math.max(0, options.ttlMs);
  const now = options.now ?? (() => Date.now());

  let entry: { value: T; expiresAt: number } | null = null;
  let inFlight: Promise<T> | null = null;

  const get = (): T | null => {
    if (!entry) return null;
    if (now() >= entry.expiresAt) {
      entry = null;
      return null;
    }
    return entry.value;
  };

  const set = (value: T): void => {
    if (ttlMs === 0) return;
    entry = { value, expiresAt: now() + ttlMs };
  };

  const clear = (): void => {
    entry = null;
    inFlight = null;
  };

  const getOrLoad = async (loader: () => Promise<T>): Promise<T> => {
    const cached = get();
    if (cached !== null) return cached;

    if (inFlight) return inFlight;

    inFlight = loader()
      .then((value) => {
        set(value);
        return value;
      })
      .finally(() => {
        inFlight = null;
      });

    return inFlight;
  };

  return { get, set, clear, getOrLoad };
}
