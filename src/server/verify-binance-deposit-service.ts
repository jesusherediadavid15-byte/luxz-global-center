import {
  BinanceUpstreamError,
  fetchBinancePayTransactions,
  findMatchingBinancePayTransaction,
  isValidDepositCode,
  normalizeDepositCode,
  type BinanceCredentials
} from './binance-pay-service.ts';
import {
  SupabaseAdminError,
  approveBinanceDeposit,
  findDepositByCode,
  verifySupabaseUserToken,
  type SupabaseAdminConfig
} from './supabase-admin-service.ts';

export type VerifyDepositRequest = {
  httpMethod: string;
  headers: Record<string, string | undefined>;
  body?: string | null;
};

export type VerifyDepositResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
};

export type VerifyDepositEnv = {
  binance: BinanceCredentials | null;
  supabase: SupabaseAdminConfig | null;
};

export type VerifyDepositDeps = {
  verifyUserToken: typeof verifySupabaseUserToken;
  findDeposit: typeof findDepositByCode;
  fetchTransactions: typeof fetchBinancePayTransactions;
  approveDeposit: typeof approveBinanceDeposit;
};

const defaultDeps: VerifyDepositDeps = {
  verifyUserToken: verifySupabaseUserToken,
  findDeposit: findDepositByCode,
  fetchTransactions: fetchBinancePayTransactions,
  approveDeposit: approveBinanceDeposit
};

const RESPONSE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function respond(statusCode: number, payload: unknown): VerifyDepositResponse {
  return {
    statusCode,
    headers: RESPONSE_HEADERS,
    body: JSON.stringify(payload)
  };
}

function getHeader(headers: Record<string, string | undefined>, name: string): string {
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower && typeof value === 'string') return value;
  }
  return '';
}

function extractBearerToken(headers: Record<string, string | undefined>): string | null {
  const auth = getHeader(headers, 'authorization').trim();
  const match = auth.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

export function readVerifyDepositEnv(env: Record<string, string | undefined>): VerifyDepositEnv {
  const apiKey = env.BINANCE_API_KEY?.trim() ?? '';
  const apiSecret = env.BINANCE_API_SECRET?.trim() ?? '';
  const url = env.SUPABASE_URL?.trim() ?? '';
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';

  return {
    binance: apiKey && apiSecret ? { apiKey, apiSecret } : null,
    supabase: url && publishableKey && serviceRoleKey ? { url, publishableKey, serviceRoleKey } : null
  };
}

export async function handleVerifyBinanceDeposit(
  request: VerifyDepositRequest,
  env: VerifyDepositEnv,
  deps: VerifyDepositDeps = defaultDeps
): Promise<VerifyDepositResponse> {
  if (request.httpMethod !== 'POST') {
    return respond(405, { error: 'Método no permitido.' });
  }

  if (!env.binance || !env.supabase) {
    return respond(503, {
      error:
        'La verificación automática de Binance aún no está configurada en el servidor (faltan credenciales de Binance o SUPABASE_SERVICE_ROLE_KEY).'
    });
  }

  const accessToken = extractBearerToken(request.headers);
  if (!accessToken) {
    return respond(401, { error: 'Debes iniciar sesión para verificar tu depósito.' });
  }

  let rawCode: unknown;
  try {
    const parsed = JSON.parse(request.body ?? '{}') as Record<string, unknown>;
    rawCode = parsed.depositCode;
  } catch {
    return respond(400, { error: 'El cuerpo de la solicitud no es JSON válido.' });
  }

  if (!isValidDepositCode(rawCode)) {
    return respond(400, { error: 'Código de depósito inválido.' });
  }
  const depositCode = normalizeDepositCode(rawCode);

  try {
    const user = await deps.verifyUserToken(env.supabase, accessToken);
    if (!user) {
      return respond(401, { error: 'Tu sesión expiró. Inicia sesión nuevamente.' });
    }

    const deposit = await deps.findDeposit(env.supabase, depositCode);
    if (!deposit || deposit.user_id !== user.id) {
      return respond(404, { error: 'No encontramos esa solicitud de depósito en tu cuenta.' });
    }

    if (deposit.method !== 'Binance') {
      return respond(400, { error: 'Solo los depósitos de Binance se pueden verificar aquí.' });
    }

    const expectedAmountUsdt = Number(deposit.amount_usdt);
    if (!Number.isFinite(expectedAmountUsdt) || expectedAmountUsdt <= 0) {
      return respond(409, { error: 'El monto de la solicitud no es válido.' });
    }

    if (deposit.status === 'aprobado') {
      return respond(200, {
        status: 'aprobado',
        depositCode,
        amountUsdt: Number(expectedAmountUsdt.toFixed(2)),
        alreadyApproved: true,
        message: 'Este depósito ya estaba aprobado y acreditado en tu saldo.'
      });
    }

    if (deposit.status !== 'pendiente') {
      return respond(409, { error: 'Esta solicitud ya no está pendiente de verificación.' });
    }

    const createdAtMs = Date.parse(deposit.created_at);
    const expiresAtMs = deposit.expires_at ? Date.parse(deposit.expires_at) : null;
    if (!Number.isFinite(createdAtMs)) {
      return respond(409, { error: 'La fecha de la solicitud no es válida.' });
    }

    const transactions = await deps.fetchTransactions(env.binance, {
      startTimeMs: createdAtMs - 60_000,
      limit: 100
    });

    const match = findMatchingBinancePayTransaction(transactions, {
      depositCode,
      expectedAmountUsdt,
      createdAtMs,
      expiresAtMs: expiresAtMs !== null && Number.isFinite(expiresAtMs) ? expiresAtMs : null
    });

    if (!match) {
      return respond(202, {
        status: 'pendiente',
        depositCode,
        message:
          'Todavía no encontramos un pago entrante en Binance Pay con ese código y monto exacto. Espera unos segundos y vuelve a intentar.'
      });
    }

    const approved = await deps.approveDeposit(env.supabase, {
      depositId: deposit.id,
      userId: user.id,
      binanceTransactionId: match.transactionId,
      amountUsdt: match.amountUsdt
    });

    return respond(200, {
      status: approved.status,
      depositCode,
      amountUsdt: Number(Number(approved.amount_usdt).toFixed(2)),
      alreadyApproved: Boolean(approved.already_approved),
      message: approved.already_approved
        ? 'Este depósito ya estaba aprobado y acreditado en tu saldo.'
        : 'Pago verificado y acreditado en tu saldo USDT.'
    });
  } catch (error) {
    if (error instanceof SupabaseAdminError && error.status === 409) {
      return respond(409, { error: error.message });
    }
    if (error instanceof BinanceUpstreamError) {
      return respond(502, { error: 'No se pudo consultar Binance Pay en este momento.' });
    }
    return respond(502, { error: 'No se pudo completar la verificación del depósito.' });
  }
}
