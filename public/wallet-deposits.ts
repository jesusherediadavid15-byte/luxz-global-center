export const WALLET_DEPOSITS_FULL_COLUMNS =
  'amount_usdt,method,country,status,payment_reference,deposit_code,expires_at,created_at';

export const WALLET_DEPOSITS_BASE_COLUMNS =
  'amount_usdt,method,country,status,payment_reference,created_at';

export const WALLET_DEPOSITS_MISSING_TABLE_MESSAGE =
  'Las solicitudes aparecerán al ejecutar WALLET_MIGRATION.sql.';

export const WALLET_DEPOSITS_MISSING_CODES_MESSAGE =
  'Falta ejecutar WALLET_CODES_MIGRATION.sql en Supabase para mostrar códigos LXZ y vencimientos.';

export type WalletDeposit = {
  id?: string;
  amount_usdt: number | string;
  method: string;
  country: string;
  status: string;
  payment_reference?: string | null;
  deposit_code?: string | null;
  expires_at?: string | null;
  receipt_path?: string | null;
  created_at: string;
};

export type PostgrestLikeError = {
  code?: string | null;
  message?: string | null;
};

export type WalletDepositsErrorKind = 'missing_code_columns' | 'missing_table' | 'other';

export type WalletDepositsQueryClient = {
  from: (table: string) => {
    select: (columns: string) => {
      order: (
        column: string,
        options: { ascending: boolean }
      ) => {
        limit: (
          count: number
        ) => PromiseLike<{ data: unknown; error: PostgrestLikeError | null }>;
      };
    };
  };
};

export type WalletDepositsResult = {
  deposits: WalletDeposit[];
  missingCodeColumns: boolean;
  errorMessage: string | null;
};

export function classifyWalletDepositsError(
  error: PostgrestLikeError
): WalletDepositsErrorKind {
  const code = error.code?.trim() ?? '';
  const message = error.message ?? '';

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    /relation\s+["']?(?:public\.)?wallet_deposits["']?\s+does not exist/i.test(message) ||
    /could not find the table\s+['"]?(?:public\.)?wallet_deposits['"]?/i.test(message)
  ) {
    return 'missing_table';
  }

  const mentionsCodeColumn = /deposit_code|expires_at/i.test(message);
  const isMissingColumn =
    code === '42703' ||
    code === 'PGRST204' ||
    /column .* does not exist|could not find .* column/i.test(message);

  if (mentionsCodeColumn && isMissingColumn) {
    return 'missing_code_columns';
  }

  return 'other';
}

export function formatWalletDepositsError(error: PostgrestLikeError): string {
  const kind = classifyWalletDepositsError(error);
  if (kind === 'missing_table') return WALLET_DEPOSITS_MISSING_TABLE_MESSAGE;
  if (kind === 'missing_code_columns') return WALLET_DEPOSITS_MISSING_CODES_MESSAGE;

  const code = error.code?.trim() ?? '';
  const detail = error.message?.trim() ?? '';
  const rlsHint =
    code === '42501'
      ? ' Verifica los permisos SELECT y las políticas RLS de wallet_deposits en Supabase.'
      : '';

  if (detail && code) {
    return `No se pudieron cargar tus depósitos: ${detail} (${code}).${rlsHint}`;
  }
  if (detail) {
    return `No se pudieron cargar tus depósitos: ${detail}.${rlsHint}`;
  }
  if (code) {
    return `No se pudieron cargar tus depósitos (código ${code}).${rlsHint}`;
  }
  return 'No se pudieron cargar tus depósitos en este momento.';
}

async function fetchDeposits(
  client: WalletDepositsQueryClient,
  columns: string
): Promise<{ deposits: WalletDeposit[]; error: PostgrestLikeError | null }> {
  const { data, error } = await client
    .from('wallet_deposits')
    .select(columns)
    .order('created_at', { ascending: false })
    .limit(30);

  if (error) {
    return { deposits: [], error };
  }

  return { deposits: Array.isArray(data) ? (data as WalletDeposit[]) : [], error: null };
}

export async function loadWalletDeposits(
  client: WalletDepositsQueryClient
): Promise<WalletDepositsResult> {
  const full = await fetchDeposits(client, WALLET_DEPOSITS_FULL_COLUMNS);
  if (!full.error) {
    return {
      deposits: full.deposits,
      missingCodeColumns: false,
      errorMessage: null
    };
  }

  if (classifyWalletDepositsError(full.error) === 'missing_code_columns') {
    const base = await fetchDeposits(client, WALLET_DEPOSITS_BASE_COLUMNS);
    if (!base.error) {
      return {
        deposits: base.deposits,
        missingCodeColumns: true,
        errorMessage: null
      };
    }
    return {
      deposits: [],
      missingCodeColumns: false,
      errorMessage: formatWalletDepositsError(base.error)
    };
  }

  return {
    deposits: [],
    missingCodeColumns: false,
    errorMessage: formatWalletDepositsError(full.error)
  };
}

export async function loadWalletDepositReceipts(
  client: WalletDepositsQueryClient
): Promise<Map<string, { id: string; receipt_path: string | null }>> {
  const map = new Map<string, { id: string; receipt_path: string | null }>();
  try {
    const { data, error } = await client
      .from('wallet_deposits')
      .select('id,deposit_code,receipt_path')
      .order('created_at', { ascending: false })
      .limit(30);
    if (error || !Array.isArray(data)) return map;
    for (const row of data) {
      if (!row || typeof row !== 'object') continue;
      const rec = row as Record<string, unknown>;
      if (typeof rec.deposit_code === 'string' && typeof rec.id === 'string') {
        map.set(rec.deposit_code, {
          id: rec.id,
          receipt_path: typeof rec.receipt_path === 'string' ? rec.receipt_path : null
        });
      }
    }
  } catch {
    // Graceful degradation before MERCADO_PAGO_RECEIPTS_MIGRATION.sql is applied.
  }
  return map;
}
