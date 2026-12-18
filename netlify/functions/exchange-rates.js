// Cotizaciones públicas Binance P2P para mostrar equivalentes informativos.
// No procesa pagos ni necesita claves privadas.
const BINANCE_URL = 'https://www.binance.com/bapi/c2c/v1/public/c2c/agent/quote-price';

function findPrice(value, depth = 0) {
  if (depth > 6 || value == null) return null;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string') {
    const n = Number(value.replace(/,/g, ''));
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findPrice(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof value === 'object') {
    for (const key of ['price', 'quotePrice', 'rate', 'unitPrice', 'referencePrice']) {
      if (value[key] != null) {
        const found = findPrice(value[key], depth + 1);
        if (found) return found;
      }
    }
    for (const child of Object.values(value)) {
      if (child && typeof child === 'object') {
        const found = findPrice(child, depth + 1);
        if (found) return found;
      }
    }
  }
  return null;
}

async function getRate(fiat) {
  const url = new URL(BINANCE_URL);
  url.searchParams.set('fiat', fiat);
  url.searchParams.set('asset', 'USDT');
  // SELL = vender USDT y recibir moneda local; se usa como referencia de conversión.
  url.searchParams.set('tradeType', 'SELL');
  const response = await fetch(url.toString(), {
    headers: { 'accept': 'application/json', 'user-agent': 'LUXZ-GLOBAL-CENTER/1.0' }
  });
  if (!response.ok) throw new Error(`Binance respondió ${response.status}`);
  const payload = await response.json();
  const price = findPrice(payload?.data ?? payload);
  if (!price) throw new Error('Binance no devolvió una cotización válida');
  return price;
}

exports.handler = async function () {
  const [ves, cop] = await Promise.allSettled([getRate('VES'), getRate('COP')]);
  const result = {
    source: 'Binance P2P',
    tradeType: 'SELL',
    updatedAt: new Date().toISOString(),
    rates: {
      VES: ves.status === 'fulfilled' ? ves.value : null,
      COP: cop.status === 'fulfilled' ? cop.value : null
    }
  };
  const anyRate = result.rates.VES || result.rates.COP;
  return {
    statusCode: anyRate ? 200 : 502,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=60, s-maxage=60',
      'access-control-allow-origin': '*'
    },
    body: JSON.stringify(result)
  };
};
