export type MercadoPagoPublicConfig = {
  cvu: string | null;
  alias: string | null;
  holder: string | null;
  note: string | null;
  configured: boolean;
  updatedAt: string | null;
};

export const PAYMENT_RECEIPTS_BUCKET = 'payment-receipts';
export const MAX_RECEIPT_IMAGE_BYTES = 5 * 1024 * 1024;
export const SIGNED_RECEIPT_TTL_SECONDS = 300;

const CVU_PATTERN = /^[0-9]{22}$/;
const ALIAS_PATTERN = /^[A-Za-z0-9._-]{3,60}$/;
const RECEIPT_PATH_PATTERN =
  /^(deposits|orders)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/receipt-\d+-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|avif)$/i;

export const DEFAULT_MERCADO_PAGO_CONFIG: MercadoPagoPublicConfig = {
  cvu: null,
  alias: null,
  holder: null,
  note: null,
  configured: false,
  updatedAt: null
};

export function normalizeCvu(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[\s-]+/g, '').trim();
  if (!cleaned) return null;
  return CVU_PATTERN.test(cleaned) ? cleaned : null;
}

export function normalizeAlias(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return ALIAS_PATTERN.test(trimmed) ? trimmed : null;
}

export function normalizeHolder(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, 80);
  return trimmed.length >= 2 ? trimmed : null;
}

export function normalizeNote(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, 240);
  return trimmed.length > 0 ? trimmed : null;
}

export function isValidReceiptPath(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return RECEIPT_PATH_PATTERN.test(value.trim());
}

export function normalizeMercadoPagoRow(row: unknown): MercadoPagoPublicConfig {
  if (!row || typeof row !== 'object') {
    return { ...DEFAULT_MERCADO_PAGO_CONFIG };
  }
  const record = row as Record<string, unknown>;
  const cvu = normalizeCvu(record.mp_cvu);
  const alias = normalizeAlias(record.mp_alias);
  const holder = normalizeHolder(record.mp_holder);
  const note = normalizeNote(record.mp_note);
  const updatedAt = typeof record.updated_at === 'string' ? record.updated_at : null;

  return {
    cvu,
    alias,
    holder,
    note,
    configured: Boolean(cvu || alias),
    updatedAt
  };
}
