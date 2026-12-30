export type LiveRates = {
  ARS: number | null;
  VES: number | null;
  COP: number | null;
  updatedAt: string | null;
};

export type LiveRateCode = 'ARS' | 'VES' | 'COP';
export const LIVE_RATES_STORAGE_KEY = 'lgc-live-rates:v1';

function isValidRate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function mergeLiveRates(
  current: LiveRates,
  incoming: Partial<Record<LiveRateCode, number | null>>,
  updatedAt?: string
): LiveRates {
  const next: LiveRates = {
    ARS: isValidRate(incoming.ARS) ? incoming.ARS : current.ARS,
    VES: isValidRate(incoming.VES) ? incoming.VES : current.VES,
    COP: isValidRate(incoming.COP) ? incoming.COP : current.COP,
    updatedAt: current.updatedAt
  };
  const hasNewRate = next.ARS !== current.ARS || next.VES !== current.VES || next.COP !== current.COP;
  if (hasNewRate && updatedAt) next.updatedAt = updatedAt;
  return next;
}

export function loadStoredLiveRates(): LiveRates {
  const fallback: LiveRates = { ARS: null, VES: null, COP: null, updatedAt: null };
  try {
    const raw = localStorage.getItem(LIVE_RATES_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<LiveRates>;
    return mergeLiveRates(fallback, {
      ARS: parsed.ARS,
      VES: parsed.VES,
      COP: parsed.COP
    }, typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined);
  } catch {
    return fallback;
  }
}

export function storeLiveRates(rates: LiveRates): void {
  try {
    localStorage.setItem(LIVE_RATES_STORAGE_KEY, JSON.stringify(rates));
  } catch {
    // Keep the in-memory rates if storage is unavailable.
  }
}
