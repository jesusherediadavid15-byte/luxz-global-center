import {
  SupabaseAdminError,
  callSupabaseRpc,
  serviceHeaders,
  supabaseBaseUrl,
  type SupabaseAdminConfig
} from './supabase-http.ts';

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

export type PurchaseOrderItemPayload = {
  sku: string;
  game_name: string;
  product_name: string;
  price_usdt: number;
  player_data: Record<string, string>;
  bonus_gems?: number;
};

export type PurchaseRpcRow = {
  purchase_id: string;
  total_usdt: number | string;
  item_count: number;
  balance_after: number | string;
  already_processed: boolean;
};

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

  const response = await fetchImpl(
    `${supabaseBaseUrl(config.url)}/rest/v1/wallet_deposits?${params.toString()}`,
    {
      method: 'GET',
      headers: serviceHeaders(config.serviceRoleKey)
    }
  );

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
  return callSupabaseRpc<ApprovalRpcRow>(
    config,
    'approve_wallet_deposit_binance',
    {
      p_deposit_id: input.depositId,
      p_user_id: input.userId,
      p_binance_transaction_id: input.binanceTransactionId,
      p_amount_usdt: input.amountUsdt
    },
    {
      defaultError: 'No se pudo aprobar el depósito en Supabase',
      unexpectedRowError: 'Respuesta inesperada al aprobar el depósito',
      mapErrorStatus: (_message, code, fallback) => (code === '23505' ? 409 : fallback)
    },
    fetchImpl
  );
}

export async function executeWalletPurchase(
  config: SupabaseAdminConfig,
  input: {
    userId: string;
    idempotencyKey: string;
    items: PurchaseOrderItemPayload[];
  },
  fetchImpl: typeof fetch = fetch
): Promise<PurchaseRpcRow> {
  return callSupabaseRpc<PurchaseRpcRow>(
    config,
    'purchase_with_wallet',
    {
      p_user_id: input.userId,
      p_idempotency_key: input.idempotencyKey,
      p_items: input.items
    },
    {
      defaultError: 'No se pudo procesar la compra con saldo.',
      unexpectedRowError: 'Respuesta inesperada al procesar la compra.',
      mapErrorStatus: (message, code, fallback) =>
        code === '23505' || /saldo insuficiente/i.test(message) ? 409 : fallback
    },
    fetchImpl
  );
}
