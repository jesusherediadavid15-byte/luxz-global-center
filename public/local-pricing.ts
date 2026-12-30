export const LOCAL_PRICE_MARGIN_PERCENT = 2;

export type LocalCurrency = 'ARS' | 'VES' | 'COP';

const EPSILON = 1e-9;

function precisionFor(currency: LocalCurrency): number {
  return currency === 'VES' ? 2 : 0;
}

export function applyLocalPriceMargin(
  baseLocalAmount: number,
  currency: LocalCurrency,
  marginPercent = LOCAL_PRICE_MARGIN_PERCENT
): number {
  if (!Number.isFinite(baseLocalAmount) || baseLocalAmount < 0) {
    throw new RangeError('El importe local base debe ser un número finito no negativo.');
  }
  if (!Number.isFinite(marginPercent) || marginPercent < 0) {
    throw new RangeError('El margen local debe ser un número finito no negativo.');
  }

  const precision = precisionFor(currency);
  const factor = 10 ** precision;
  const markedUp = baseLocalAmount * (1 + marginPercent / 100);
  return Math.ceil(markedUp * factor - EPSILON) / factor;
}

export function calculateLocalPrice(
  usd: number,
  exchangeRate: number,
  currency: LocalCurrency,
  marginPercent = LOCAL_PRICE_MARGIN_PERCENT
): number | null {
  if (
    !Number.isFinite(usd) ||
    usd < 0 ||
    !Number.isFinite(exchangeRate) ||
    exchangeRate <= 0
  ) {
    return null;
  }

  return applyLocalPriceMargin(usd * exchangeRate, currency, marginPercent);
}

export function formatLocalPrice(amount: number, currency: LocalCurrency): string {
  if (!Number.isFinite(amount)) return '';

  if (currency === 'ARS') {
    return `$${amount.toLocaleString('es-AR', { maximumFractionDigits: 0 })} ARS`;
  }
  if (currency === 'VES') {
    return `Bs. ${amount.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `$ ${amount.toLocaleString('es-CO', { maximumFractionDigits: 0 })} COP`;
}
