export type WalletDepositRow = {
  amount_usdt: number | string;
  method: string;
  country: string;
  status: string;
  payment_reference?: string | null;
  deposit_code?: string | null;
  expires_at?: string | null;
  created_at: string;
};

export type WalletDepositQueryError = {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
};

export type WalletDepositQueryResult = {
  data: WalletDepositRow[] | null;
  error: WalletDepositQueryError | null;
};

export type WalletDepositClient = {
  from: (table: string) => {
    select: (columns: string) => {
      order: (column: string, options: { ascending: boolean }) => {
        limit: (count: number) => PromiseLike<WalletDepositQueryResult>;
      };
    };
  };
};

export type LoadWalletDepositsResult =
  | {
      status: 'ok';
      deposits: WalletDepositRow[];
      codesSchemaAvailable: boolean;
      warning?: string;
    }
  | {
      status: 'error';
      message: string;
      error: WalletDepositQueryError;
    };

export const WALLET_DEPOSITS_FULL_COLUMNS =
  'amount_usdt,method,country,status,payment_reference,deposit_code,expires_at,created_at';
export const WALLET_DEPOSITS_BASE_COLUMNS =
  'amount_usdt,method,country,status,payment_reference,created_at';

const CODES_MIGRATION_WARNING =
  'Mostrando depósitos sin código único porque faltan las columnas deposit_code/expires_at. Ejecuta WALLET_CODES_MIGRATION.sql en Supabase (o recarga el esquema) para habilitar los códigos LXZ.';

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return char;
    }
  });
}

function queryWalletDeposits(
  client: WalletDepositClient,
  columns: string
): PromiseLike<WalletDepositQueryResult> {
  return client
    .from('wallet_deposits')
    .select(columns)
    .order('created_at', { ascending: false })
    .limit(30);
}

export function isMissingDepositCodeColumnError(error: WalletDepositQueryError): boolean {
  const code = (error.code ?? '').toUpperCase();
  if (code !== '42703' && code !== 'PGRST204') return false;
  const text = `${error.message ?? ''} ${error.details ?? ''} ${error.hint ?? ''}`.toLowerCase();
  return text.includes('deposit_code') || text.includes('expires_at');
}

function appendErrorDetail(baseMessage: string, error: WalletDepositQueryError): string {
  const parts: string[] = [];
  if (error.message) parts.push(error.message.trim());
  if (error.hint) parts.push(error.hint.trim());
  if (parts.length === 0) return baseMessage;
  return `${baseMessage} Detalle: ${parts.join(' ')}`;
}

export function formatWalletDepositsErrorMessage(error: WalletDepositQueryError): string {
  const code = (error.code ?? '').toUpperCase();

  if (code === '42P01') {
    return 'Las solicitudes aparecerán al ejecutar WALLET_MIGRATION.sql en Supabase.';
  }

  if (code === 'PGRST205') {
    return "No se encontró la tabla wallet_deposits en la caché de la API de Supabase. Verifica que WALLET_MIGRATION.sql esté ejecutado y recarga el esquema (NOTIFY pgrst, 'reload schema').";
  }

  if (code === '42501') {
    return appendErrorDetail(
      'No tienes permiso para leer tus depósitos en Supabase (código 42501). Verifica las políticas RLS y los permisos SELECT del rol authenticated sobre wallet_deposits.',
      error
    );
  }

  const prefix = code
    ? `No se pudieron cargar tus depósitos (código ${code}).`
    : 'No se pudieron cargar tus depósitos.';

  return appendErrorDetail(prefix, error);
}

export async function loadWalletDeposits(
  client: WalletDepositClient
): Promise<LoadWalletDepositsResult> {
  const primary = await queryWalletDeposits(client, WALLET_DEPOSITS_FULL_COLUMNS);
  if (!primary.error) {
    return {
      status: 'ok',
      deposits: primary.data ?? [],
      codesSchemaAvailable: true
    };
  }

  if (isMissingDepositCodeColumnError(primary.error)) {
    const fallback = await queryWalletDeposits(client, WALLET_DEPOSITS_BASE_COLUMNS);
    if (!fallback.error) {
      return {
        status: 'ok',
        deposits: fallback.data ?? [],
        codesSchemaAvailable: false,
        warning: CODES_MIGRATION_WARNING
      };
    }

    return {
      status: 'error',
      message: formatWalletDepositsErrorMessage(fallback.error),
      error: fallback.error
    };
  }

  return {
    status: 'error',
    message: formatWalletDepositsErrorMessage(primary.error),
    error: primary.error
  };
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? escapeHtml(value) : date.toLocaleString('es-AR');
}

function formatDepositRow(deposit: WalletDepositRow): string {
  const numericAmount = Number(deposit.amount_usdt);
  const amountLabel = Number.isFinite(numericAmount)
    ? numericAmount.toFixed(2)
    : escapeHtml(deposit.amount_usdt);

  const metaParts = [
    escapeHtml(deposit.country),
    escapeHtml(deposit.status)
  ];

  if (deposit.deposit_code) {
    metaParts.push(`Código: ${escapeHtml(deposit.deposit_code)}`);
  }
  if (deposit.expires_at) {
    metaParts.push(`Vence: ${formatDate(deposit.expires_at)}`);
  }
  if (deposit.payment_reference) {
    metaParts.push(`Ref.: ${escapeHtml(deposit.payment_reference)}`);
  }
  metaParts.push(formatDate(deposit.created_at));

  return `<div class="account-row"><b>${amountLabel} USDT · ${escapeHtml(deposit.method)}</b><small>${metaParts.join(' · ')}</small></div>`;
}

export function renderWalletDepositsHtml(result: LoadWalletDepositsResult): string {
  if (result.status === 'error') {
    return `<p>${escapeHtml(result.message)}</p>`;
  }

  const warningHtml = result.warning
    ? `<p class="account-status">${escapeHtml(result.warning)}</p>`
    : '';

  if (result.deposits.length === 0) {
    return `${warningHtml}<p>No tienes solicitudes de depósito.</p>`;
  }

  return `${warningHtml}${result.deposits.map(formatDepositRow).join('')}`;
}
