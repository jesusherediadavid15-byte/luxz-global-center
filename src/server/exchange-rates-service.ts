import { findPrice } from './quote-price.ts';
import { createRedisClientFromEnv, type RedisClient } from './redis-client.ts';
import { createSharedTtlCache } from './shared-cache.ts';

export const BINANCE_P2P_QUOTE_URL =
  'https://www.binance.com/bapi/c2c/v1/public/c2c/agent/quote-price';
export const EXCHANGE_RATES_CACHE_TTL_MS = 60_000;
export const EXCHANGE_RATE_REQUEST_TIMEOUT_MS = 8_000;

export type SupportedFiat = 'ARS' | 'VES' | 'COP';

export type ExchangeRatesResponse = {
  source: 'Binance P2P';
  tradeType: 'SELL';
  updatedAt: string;
  rates: Record<SupportedFiat, number | null>;
};

export async function fetchBinanceP2PRate(
  fiat: SupportedFiat,
  fetchImpl: typeof fetch = fetch
): Promise<number> {
  const url = new URL(BINANCE_P2P_QUOTE_URL);
  url.searchParams.set('fiat', fiat);
  url.searchParams.set('asset', 'USDT');
  // SELL = vender USDT y recibir moneda local; se usa como referencia de conversión.
  url.searchParams.set('tradeType', 'SELL');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), EXCHANGE_RATE_REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchImpl(url.toString(), {
      headers: { accept: 'application/json', 'user-agent': 'LUXZ-GLOBAL-CENTER/1.0' },
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) throw new Error(`Binance respondió ${response.status}`);

  const payload = (await response.json()) as unknown;
  const payloadRecord =
    payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
  const price = findPrice(payloadRecord.data ?? payload);
  if (!price) throw new Error('Binance no devolvió una cotización válida');
  return price;
}

export async function loadExchangeRates(
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date()
): Promise<ExchangeRatesResponse> {
  const [ars, ves, cop] = await Promise.allSettled([
    fetchBinanceP2PRate('ARS', fetchImpl),
    fetchBinanceP2PRate('VES', fetchImpl),
    fetchBinanceP2PRate('COP', fetchImpl)
  ]);

  return {
    source: 'Binance P2P',
    tradeType: 'SELL',
    updatedAt: now().toISOString(),
    rates: {
      ARS: ars.status === 'fulfilled' ? ars.value : null,
      VES: ves.status === 'fulfilled' ? ves.value : null,
      COP: cop.status === 'fulfilled' ? cop.value : null
    }
  };
}

const defaultRatesCache = createSharedTtlCache<ExchangeRatesResponse>({
  key: 'lgc:rates:p2p:v1',
  ttlMs: EXCHANGE_RATES_CACHE_TTL_MS
});

export async function getCachedExchangeRates(
  fetchImpl: typeof fetch = fetch,
  redis: RedisClient | null = createRedisClientFromEnv()
): Promise<ExchangeRatesResponse> {
  return defaultRatesCache.getOrLoad(async () => {
    const result = await loadExchangeRates(fetchImpl);
    if (!result.rates.ARS && !result.rates.VES && !result.rates.COP) {
      throw new Error('No se pudieron obtener cotizaciones de Binance P2P.');
    }
    return result;
  }, redis).catch(() => loadExchangeRates(fetchImpl));
}

export function clearExchangeRatesCache(): void {
  defaultRatesCache.clear();
}
