import crypto from 'node:crypto';

export const BINANCE_API_BASE_URL = 'https://api.binance.com';
export const DEPOSIT_CODE_PATTERN = /^LXZ-[A-F0-9]{10}$/;
const DEPOSIT_CODE_GLOBAL_PATTERN = /\bLXZ-[A-F0-9]{10}\b/gi;
const CLOCK_SKEW_BUFFER_MS = 60_000;
const AMOUNT_TOLERANCE_USDT = 0.005;

export type BinanceCredentials = {
  apiKey: string;
  apiSecret: string;
};

export type RawBinancePayTransaction = {
  transactionId?: unknown;
  orderId?: unknown;
  note?: unknown;
  orderType?: unknown;
  transactionTime?: unknown;
  amount?: unknown;
  currency?: unknown;
};

export type MatchedBinancePayTransaction = {
  transactionId: string;
  orderId: string | null;
  amountUsdt: number;
  currency: 'USDT';
  transactionTimeMs: number;
};

export type BinanceMatchCriteria = {
  depositCode: string;
  expectedAmountUsdt: number;
  createdAtMs: number;
  expiresAtMs: number | null;
};

export function isValidDepositCode(value: unknown): value is string {
  return typeof value === 'string' && DEPOSIT_CODE_PATTERN.test(value.trim().toUpperCase());
}

export function normalizeDepositCode(value: string): string {
  return value.trim().toUpperCase();
}

export function extractDepositCodes(note: unknown): string[] {
  if (typeof note !== 'string' || !note.trim()) return [];
  const matches = note.match(DEPOSIT_CODE_GLOBAL_PATTERN);
  return matches ? matches.map((entry) => entry.toUpperCase()) : [];
}

export function signBinanceQuery(query: string, apiSecret: string): string {
  return crypto.createHmac('sha256', apiSecret).update(query).digest('hex');
}

export function findMatchingBinancePayTransaction(
  transactions: readonly RawBinancePayTransaction[],
  criteria: BinanceMatchCriteria
): MatchedBinancePayTransaction | null {
  const targetCode = normalizeDepositCode(criteria.depositCode);
  const minTimeMs = criteria.createdAtMs - CLOCK_SKEW_BUFFER_MS;
  const maxTimeMs =
    criteria.expiresAtMs !== null ? criteria.expiresAtMs + CLOCK_SKEW_BUFFER_MS : null;

  for (const tx of transactions) {
    const transactionId =
      typeof tx.transactionId === 'string' && tx.transactionId.trim().length > 0
        ? tx.transactionId.trim()
        : null;
    if (!transactionId) continue;

    const currency = typeof tx.currency === 'string' ? tx.currency.toUpperCase() : '';
    if (currency !== 'USDT') continue;

    const amount = Number(tx.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    if (Math.abs(amount - criteria.expectedAmountUsdt) >= AMOUNT_TOLERANCE_USDT) continue;

    const transactionTimeMs = Number(tx.transactionTime);
    if (!Number.isFinite(transactionTimeMs)) continue;
    if (transactionTimeMs < minTimeMs) continue;
    if (maxTimeMs !== null && transactionTimeMs > maxTimeMs) continue;

    const codes = extractDepositCodes(tx.note);
    if (!codes.includes(targetCode)) continue;

    return {
      transactionId,
      orderId: typeof tx.orderId === 'string' ? tx.orderId : null,
      amountUsdt: Number(amount.toFixed(2)),
      currency: 'USDT',
      transactionTimeMs
    };
  }

  return null;
}

export class BinanceUpstreamError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = 'BinanceUpstreamError';
    this.status = status;
  }
}

export async function fetchBinanceServerTime(
  fetchImpl: typeof fetch = fetch
): Promise<number> {
  const response = await fetchImpl(`${BINANCE_API_BASE_URL}/api/v3/time`, {
    method: 'GET',
    headers: { Accept: 'application/json' }
  });
  if (!response.ok) {
    throw new BinanceUpstreamError('No se pudo sincronizar el reloj con Binance', response.status);
  }
  const payload = (await response.json()) as { serverTime?: unknown };
  const serverTime = Number(payload.serverTime);
  if (!Number.isFinite(serverTime) || serverTime <= 0) {
    throw new BinanceUpstreamError('Binance devolvió una hora inválida');
  }
  return serverTime;
}

export async function fetchBinancePayTransactions(
  credentials: BinanceCredentials,
  options: { startTimeMs: number; limit?: number },
  fetchImpl: typeof fetch = fetch
): Promise<RawBinancePayTransaction[]> {
  const serverTime = await fetchBinanceServerTime(fetchImpl);
  const startTime = Math.max(0, Math.floor(options.startTimeMs));
  const limit = Math.min(100, Math.max(1, options.limit ?? 100));

  const query = new URLSearchParams({
    startTime: String(startTime),
    limit: String(limit),
    timestamp: String(Math.floor(serverTime)),
    recvWindow: '10000'
  });
  query.set('signature', signBinanceQuery(query.toString(), credentials.apiSecret));

  const response = await fetchImpl(
    `${BINANCE_API_BASE_URL}/sapi/v1/pay/transactions?${query.toString()}`,
    {
      method: 'GET',
      headers: {
        'X-MBX-APIKEY': credentials.apiKey,
        Accept: 'application/json'
      }
    }
  );

  if (!response.ok) {
    throw new BinanceUpstreamError('Binance rechazó la consulta de transacciones', response.status);
  }

  const payload = (await response.json()) as { success?: unknown; data?: unknown };
  if (payload.success === false || !Array.isArray(payload.data)) {
    throw new BinanceUpstreamError('Respuesta de Binance Pay inválida');
  }

  return payload.data as RawBinancePayTransaction[];
}
