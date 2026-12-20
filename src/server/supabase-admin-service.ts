export type SupabaseAdminConfig = {
  url: string;
  publishableKey: string;
  serviceRoleKey: string;
};

export type VerifiedSupabaseUser = {
  id: string;
  email: string | null;
};

export type DepositRecord = {
  id: string;
  user_id: string;
  method: string;
  amount_usdt: number | string;
  status: string;
  deposit_code: string | null;
  created_at: string;
  expires_at: string | null;
  binance_transaction_id?: string | null;
};

export type ApprovalRpcRow = {
  deposit_id: string;
  status: string;
  amount_usdt: number | string;
  already_approved: boolean;
};

export class SupabaseAdminError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = 'SupabaseAdminError';
    this.status = status;
  }
}

function baseUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

function serviceHeaders(serviceRoleKey: string): Record<string, string> {
  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    Accept: 'application/json',
    'Content-Type': 'application/json'
  };
}

export async function verifySupabaseUserToken(
  config: SupabaseAdminConfig,
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<VerifiedSupabaseUser | null> {
  const response = await fetchImpl(`${baseUrl(config.url)}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: config.publishableKey,
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json'
    }
  });

  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) {
    throw new SupabaseAdminError('No se pudo verificar la sesión en Supabase', response.status);
  }

  const payload = (await response.json()) as { id?: unknown; email?: unknown };
  if (typeof payload.id !== 'string' || !payload.id) return null;

  return {
    id: payload.id,
    email: typeof payload.email === 'string' ? payload.email : null
  };
}

export async function findDepositByCode(
  config: SupabaseAdminConfig,
  depositCode: string,
  fetchImpl: typeof fetch = fetch
): Promise<DepositRecord | null> {
  const params = new URLSearchParams({
    deposit_code: `eq.${depositCode}`,
    select:
      'id,user_id,method,amount_usdt,status,deposit_code,created_at,expires_at,binance_transaction_id',
    limit: '1'
  });

  const response = await fetchImpl(`${baseUrl(config.url)}/rest/v1/wallet_deposits?${params.toString()}`, {
    method: 'GET',
    headers: serviceHeaders(config.serviceRoleKey)
  });

  if (!response.ok) {
    throw new SupabaseAdminError(
      'No se pudo consultar la solicitud de depósito en Supabase',
      response.status
    );
  }

  const rows = (await response.json()) as unknown;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return rows[0] as DepositRecord;
}

export async function approveBinanceDeposit(
  config: SupabaseAdminConfig,
  input: {
    depositId: string;
    userId: string;
    binanceTransactionId: string;
    amountUsdt: number;
  },
  fetchImpl: typeof fetch = fetch
): Promise<ApprovalRpcRow> {
  const response = await fetchImpl(
    `${baseUrl(config.url)}/rest/v1/rpc/approve_wallet_deposit_binance`,
    {
      method: 'POST',
      headers: serviceHeaders(config.serviceRoleKey),
      body: JSON.stringify({
        p_deposit_id: input.depositId,
        p_user_id: input.userId,
        p_binance_transaction_id: input.binanceTransactionId,
        p_amount_usdt: input.amountUsdt
      })
    }
  );

  if (!response.ok) {
    let message = 'No se pudo aprobar el depósito en Supabase';
    try {
      const err = (await response.json()) as { code?: unknown; message?: unknown };
      if (err.code === '23505') {
        throw new SupabaseAdminError(
          'Esta transacción de Binance ya fue utilizada en otro depósito.',
          409
        );
      }
      if (typeof err.message === 'string' && err.message.trim()) {
        message = err.message.trim();
      }
    } catch (error) {
      if (error instanceof SupabaseAdminError) throw error;
    }
    throw new SupabaseAdminError(message, response.status);
  }

  const payload = (await response.json()) as unknown;
  const row = Array.isArray(payload) ? payload[0] : payload;
  if (!row || typeof row !== 'object') {
    throw new SupabaseAdminError('Respuesta inesperada al aprobar el depósito');
  }
  return row as ApprovalRpcRow;
}

export type PurchaseOrderItemPayload = {
  sku: string;
  game_name: string;
  product_name: string;
  price_usdt: number;
  player_data: Record<string, string>;
};

export type PurchaseRpcRow = {
  purchase_id: string;
  total_usdt: number | string;
  item_count: number;
  balance_after: number | string;
  already_processed: boolean;
};

export async function executeWalletPurchase(
  config: SupabaseAdminConfig,
  input: {
    userId: string;
    idempotencyKey: string;
    items: PurchaseOrderItemPayload[];
  },
  fetchImpl: typeof fetch = fetch
): Promise<PurchaseRpcRow> {
  const response = await fetchImpl(`${baseUrl(config.url)}/rest/v1/rpc/purchase_with_wallet`, {
    method: 'POST',
    headers: serviceHeaders(config.serviceRoleKey),
    body: JSON.stringify({
      p_user_id: input.userId,
      p_idempotency_key: input.idempotencyKey,
      p_items: input.items
    })
  });

  if (!response.ok) {
    let message = 'No se pudo procesar la compra con saldo.';
    let status = response.status;
    try {
      const err = (await response.json()) as { code?: unknown; message?: unknown };
      if (typeof err.message === 'string' && err.message.trim()) {
        message = err.message.trim();
        if (/saldo insuficiente/i.test(message)) {
          status = 409;
        }
      }
      if (err.code === '23505') {
        status = 409;
      }
    } catch {
      // Keep default error message
    }
    throw new SupabaseAdminError(message, status);
  }

  const payload = (await response.json()) as unknown;
  const row = Array.isArray(payload) ? payload[0] : payload;
  if (!row || typeof row !== 'object') {
    throw new SupabaseAdminError('Respuesta inesperada al procesar la compra.');
  }
  return row as PurchaseRpcRow;
}
