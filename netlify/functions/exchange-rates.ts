import type { Handler } from '@netlify/functions';
import { getCachedExchangeRates } from '../../src/server/exchange-rates-service.ts';

// Cotizaciones públicas Binance P2P para mostrar equivalentes informativos (ARS, VES, COP).
// No procesa pagos ni necesita claves privadas.
export const handler: Handler = async function () {
  const result = await getCachedExchangeRates();
  const anyRate = result.rates.ARS || result.rates.VES || result.rates.COP;

  return {
    statusCode: anyRate ? 200 : 502,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': anyRate ? 'public, max-age=60, s-maxage=60' : 'no-store',
      'access-control-allow-origin': '*'
    },
    body: JSON.stringify(result)
  };
};
