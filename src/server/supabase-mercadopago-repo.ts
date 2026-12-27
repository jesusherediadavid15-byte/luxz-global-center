import {
  DEFAULT_MERCADO_PAGO_CONFIG,
  PAYMENT_RECEIPTS_BUCKET,
  SIGNED_RECEIPT_TTL_SECONDS,
  normalizeMercadoPagoRow,
  type MercadoPagoPublicConfig
} from './mercadopago-types.ts';
import type { PurchaseOrderItemPayload } from './supabase-admin-service.ts';
import {
  SupabaseAdminError,
  callSupabaseRpc,
  serviceHeaders,
  supabaseBaseUrl,
  type SupabaseAdminConfig
} from './supabase-http.ts';

const MISSING_MIGRATION_MESSAGE =
  'Falta ejecutar MERCADO_PAGO_RECEIPTS_MIGRATION.sql en Supabase.';

async function readJsonSafe(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function readErrorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    const msg = record.message ?? record.error;
    if (typeof msg === 'string' && msg.trim()) return msg.trim();
  }
  return fallback;
}

function isMissingSchemaError(status: number, body: unknown): boolean {
  if (status === 404) return true;
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    const code = String(record.code ?? '');
    if (code === 'PGRST205' || code === 'PGRST204' || code === '42P01' || code === '42703') {
      return true;
    }
    const text = `${String(record.message ?? '')} ${String(record.error ?? '')}`.toLowerCase();
    if (text.includes('bucket') && text.includes('not found')) return true;
  }
  return false;
}

export type SaveMercadoPagoConfigInput = {
  cvu: string | null;
  alias: string | null;
  holder: string | null;
  note: string | null;
  actorUserId: string;
};

export async function fetchMercadoPagoConfig(
  config: SupabaseAdminConfig,
  options?: { throwIfMissing?: boolean },
  fetchImpl: typeof fetch = fetch
): Promise<MercadoPagoPublicConfig> {
  const response = await fetchImpl(
    `${supabaseBaseUrl(config.url)}/rest/v1/payment_settings?id=eq.default&select=mp_cvu,mp_alias,mp_holder,mp_note,updated_at&limit=1`,
    { method: 'GET', headers: serviceHeaders(config.serviceRoleKey) }
  );

  if (!response.ok) {
    const body = await readJsonSafe(response);
    if (isMissingSchemaError(response.status, body)) {
      if (options?.throwIfMissing) {
        throw new SupabaseAdminError(MISSING_MIGRATION_MESSAGE, 503);
      }
      return { ...DEFAULT_MERCADO_PAGO_CONFIG };
    }
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo cargar la configuración de Mercado Pago.'),
      response.status
    );
  }

  const body = (await readJsonSafe(response)) as unknown;
  const row = Array.isArray(body) ? body[0] : body;
  return normalizeMercadoPagoRow(row);
}

export async function saveMercadoPagoConfig(
  config: SupabaseAdminConfig,
  input: SaveMercadoPagoConfigInput,
  fetchImpl: typeof fetch = fetch
): Promise<MercadoPagoPublicConfig> {
  const response = await fetchImpl(`${supabaseBaseUrl(config.url)}/rest/v1/payment_settings`, {
    method: 'POST',
    headers: {
      ...serviceHeaders(config.serviceRoleKey),
      Prefer: 'resolution=merge-duplicates,return=representation'
    },
    body: JSON.stringify({
      id: 'default',
      mp_cvu: input.cvu,
      mp_alias: input.alias,
      mp_holder: input.holder,
      mp_note: input.note,
      updated_by: input.actorUserId,
      updated_at: new Date().toISOString()
    })
  });

  if (!response.ok) {
    const body = await readJsonSafe(response);
    if (isMissingSchemaError(response.status, body)) {
      throw new SupabaseAdminError(MISSING_MIGRATION_MESSAGE, 503);
    }
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo guardar la configuración de Mercado Pago.'),
      response.status
    );
  }

  const body = (await readJsonSafe(response)) as unknown;
  const row = Array.isArray(body) ? body[0] : body;
  return normalizeMercadoPagoRow(row);
}

export async function uploadPaymentReceipt(
  config: SupabaseAdminConfig,
  input: {
    kind: 'deposits' | 'orders';
    userId: string;
    bytes: Uint8Array;
    contentType: string;
    ext: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<{ objectPath: string }> {
  const baseUrl = supabaseBaseUrl(config.url);
  const objectPath = `${input.kind}/${input.userId}/receipt-${Date.now()}-${crypto.randomUUID()}.${input.ext}`;

  const response = await fetchImpl(
    `${baseUrl}/storage/v1/object/${PAYMENT_RECEIPTS_BUCKET}/${objectPath}`,
    {
      method: 'POST',
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
        'Content-Type': input.contentType,
        'x-upsert': 'false'
      },
      body: new Uint8Array(input.bytes)
    }
  );

  if (!response.ok) {
    const body = await readJsonSafe(response);
    if (isMissingSchemaError(response.status, body)) {
      throw new SupabaseAdminError(MISSING_MIGRATION_MESSAGE, 503);
    }
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo subir el comprobante.'),
      response.status
    );
  }

  return { objectPath };
}

export async function createSignedReceiptUrl(
  config: SupabaseAdminConfig,
  objectPath: string,
  expiresInSeconds = SIGNED_RECEIPT_TTL_SECONDS,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const baseUrl = supabaseBaseUrl(config.url);
  const response = await fetchImpl(
    `${baseUrl}/storage/v1/object/sign/${PAYMENT_RECEIPTS_BUCKET}/${objectPath}`,
    {
      method: 'POST',
      headers: serviceHeaders(config.serviceRoleKey),
      body: JSON.stringify({ expiresIn: expiresInSeconds })
    }
  );

  if (!response.ok) {
    const body = await readJsonSafe(response);
    if (isMissingSchemaError(response.status, body)) {
      throw new SupabaseAdminError(MISSING_MIGRATION_MESSAGE, 503);
    }
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo generar el enlace temporal del comprobante.'),
      response.status
    );
  }

  const payload = (await readJsonSafe(response)) as { signedURL?: unknown } | null;
  const signedPath = typeof payload?.signedURL === 'string' ? payload.signedURL : '';
  if (!signedPath) {
    throw new SupabaseAdminError('Supabase no devolvió el enlace del comprobante.', 502);
  }
  if (/^https?:\/\//i.test(signedPath)) return signedPath;
  const normalizedPath = signedPath.startsWith('/') ? signedPath : `/${signedPath}`;
  return `${baseUrl}/storage/v1${normalizedPath}`;
}

export async function attachDepositReceipt(
  config: SupabaseAdminConfig,
  input: {
    userId: string;
    depositId: string;
    receiptPath: string;
    paymentReference?: string | null;
  },
  fetchImpl: typeof fetch = fetch
): Promise<{ id: string; receiptPath: string }> {
  const baseUrl = supabaseBaseUrl(config.url);
  const headers = serviceHeaders(config.serviceRoleKey);

  const getRes = await fetchImpl(
    `${baseUrl}/rest/v1/wallet_deposits?id=eq.${encodeURIComponent(input.depositId)}&select=id,user_id,method,status&limit=1`,
    { method: 'GET', headers }
  );
  if (!getRes.ok) {
    const body = await readJsonSafe(getRes);
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo consultar la solicitud de depósito.'),
      getRes.status
    );
  }

  const rows = (await readJsonSafe(getRes)) as Array<{
    id: string;
    user_id: string;
    method: string;
    status: string;
  }> | null;
  const deposit = Array.isArray(rows) ? rows[0] : undefined;
  if (!deposit) {
    throw new SupabaseAdminError('Solicitud de depósito no encontrada.', 404);
  }
  if (deposit.user_id !== input.userId) {
    throw new SupabaseAdminError('No puedes adjuntar comprobantes a otra cuenta.', 403);
  }
  if (deposit.method !== 'Mercado Pago') {
    throw new SupabaseAdminError('Solo las solicitudes de Mercado Pago aceptan comprobante.', 400);
  }
  if (deposit.status !== 'pendiente') {
    throw new SupabaseAdminError('Esta solicitud ya fue revisada y no admite cambios.', 409);
  }

  const patchBody: Record<string, unknown> = {
    receipt_path: input.receiptPath,
    receipt_uploaded_at: new Date().toISOString()
  };
  if (input.paymentReference) {
    patchBody.payment_reference = input.paymentReference.trim().slice(0, 120);
  }

  const patchRes = await fetchImpl(
    `${baseUrl}/rest/v1/wallet_deposits?id=eq.${encodeURIComponent(input.depositId)}&user_id=eq.${encodeURIComponent(input.userId)}`,
    {
      method: 'PATCH',
      headers: { ...headers, Prefer: 'return=minimal' },
      body: JSON.stringify(patchBody)
    }
  );
  if (!patchRes.ok) {
    const body = await readJsonSafe(patchRes);
    if (isMissingSchemaError(patchRes.status, body)) {
      throw new SupabaseAdminError(MISSING_MIGRATION_MESSAGE, 503);
    }
    throw new SupabaseAdminError(
      readErrorMessage(body, 'No se pudo vincular el comprobante al depósito.'),
      patchRes.status
    );
  }

  return { id: deposit.id, receiptPath: input.receiptPath };
}

export async function executeMercadoPagoOrder(
  config: SupabaseAdminConfig,
  input: {
    userId: string;
    idempotencyKey: string;
    receiptPath: string;
    items: PurchaseOrderItemPayload[];
  },
  fetchImpl: typeof fetch = fetch
): Promise<{
  order_ids: string[];
  total_usdt: number | string;
  item_count: number;
  already_processed: boolean;
}> {
  return callSupabaseRpc(
    config,
    'create_mercadopago_orders',
    {
      p_user_id: input.userId,
      p_idempotency_key: input.idempotencyKey,
      p_receipt_path: input.receiptPath,
      p_items: input.items
    },
    {
      defaultError: 'No se pudo registrar el pedido de Mercado Pago.',
      mapErrorStatus: (message, code, fallback) => {
        if (code === '42883' || code === 'PGRST202' || /create_mercadopago_orders/i.test(message)) {
          return 503;
        }
        return fallback;
      },
      unexpectedRowError: 'Respuesta inesperada al registrar el pedido.'
    },
    fetchImpl
  );
}

export async function recordPaymentSettingsAuditLog(
  config: SupabaseAdminConfig,
  entry: {
    actorUserId: string;
    action: string;
    targetId: string;
    metadata?: Record<string, unknown>;
  },
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  try {
    await fetchImpl(`${supabaseBaseUrl(config.url)}/rest/v1/admin_audit_logs`, {
      method: 'POST',
      headers: serviceHeaders(config.serviceRoleKey),
      body: JSON.stringify({
        actor_user_id: entry.actorUserId,
        action: entry.action,
        target_type: 'payment_settings',
        target_id: entry.targetId,
        metadata: entry.metadata ?? {}
      })
    });
  } catch {
    // Best-effort audit logging.
  }
}
