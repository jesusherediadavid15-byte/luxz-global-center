import type { ServerEnv } from './env.ts';
import { getCachedExchangeRates } from './exchange-rates-service.ts';
import { jsonResponse, methodNotAllowed } from './http.ts';
import { createRedisClientFromEnv } from './redis-client.ts';
import { listExchangeRates } from './admin-pricing-repo.ts';

export type ExchangeRatesDeps = {
  fetchImpl?: typeof fetch;
  env?: ServerEnv;
};

// Cotizaciones públicas Binance P2P para mostrar equivalentes informativos (ARS, VES, COP).
// No procesa pagos ni necesita claves privadas.
export async function handleExchangeRates(
  method: string,
  deps: ExchangeRatesDeps = {}
): Promise<Response> {
  if (method !== 'GET') return methodNotAllowed('GET');

  const fetchImpl = deps.fetchImpl ?? fetch;
  const redis = deps.env ? createRedisClientFromEnv(deps.env) : null;
  const supabase = deps.env?.SUPABASE_URL && deps.env.SUPABASE_PUBLISHABLE_KEY && deps.env.SUPABASE_SERVICE_ROLE_KEY
    ? {
        url: deps.env.SUPABASE_URL,
        publishableKey: deps.env.SUPABASE_PUBLISHABLE_KEY,
        serviceRoleKey: deps.env.SUPABASE_SERVICE_ROLE_KEY
      }
    : null;
  if (supabase) {
    try {
      const configured = await listExchangeRates(supabase);
      const rates = configured.reduce<Record<'ARS' | 'VES' | 'COP', number | null>>(
        (result, row) => ({ ...result, [row.currency]: Number(row.rate) }),
        { ARS: null, VES: null, COP: null }
      );
      if (rates.ARS || rates.VES || rates.COP) {
        const latest = configured.map((row) => row.updated_at).sort().at(-1) ?? new Date().toISOString();
        return jsonResponse(
          { source: 'Configuración administrativa', tradeType: 'SELL', updatedAt: latest, rates },
          200,
          { 'cache-control': 'no-store', 'access-control-allow-origin': '*' }
        );
      }
    } catch {
      // Fall back to Binance P2P if manual settings are unavailable.
    }
  }
  const result = await getCachedExchangeRates(fetchImpl, redis);
  const anyRate = result.rates.ARS || result.rates.VES || result.rates.COP;

  return jsonResponse(result, anyRate ? 200 : 502, {
    'cache-control': anyRate ? 'public, max-age=60, s-maxage=60' : 'no-store',
    'access-control-allow-origin': '*'
  });
}
