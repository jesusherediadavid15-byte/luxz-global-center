import { API_ENDPOINTS } from './api-endpoints';
import { escapeHtml } from './html-escape';
import type { WalletPurchaseItemInput } from './wallet-purchase';

export type MercadoPagoPublicConfig = {
  cvu: string | null;
  alias: string | null;
  holder: string | null;
  note: string | null;
  configured: boolean;
  updatedAt?: string | null;
};

export const DEFAULT_MERCADO_PAGO_PUBLIC_CONFIG: MercadoPagoPublicConfig = {
  cvu: null,
  alias: null,
  holder: null,
  note: null,
  configured: false,
  updatedAt: null
};

export const MAX_MP_RECEIPT_BYTES = 5 * 1024 * 1024;
export const ALLOWED_MP_RECEIPT_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif'
]);

export function validateReceiptFile(file: File | null | undefined): string | null {
  if (!file) return 'Adjunta la captura de la transferencia de Mercado Pago.';
  if (!ALLOWED_MP_RECEIPT_MIME.has(file.type)) {
    return 'Formato no permitido. Sube una imagen JPEG, PNG, WebP o AVIF.';
  }
  if (file.size <= 0) return 'El archivo seleccionado está vacío.';
  if (file.size > MAX_MP_RECEIPT_BYTES) {
    return 'La captura supera el tamaño máximo de 5 MB.';
  }
  return null;
}

export function normalizeMercadoPagoPayload(raw: unknown): MercadoPagoPublicConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_MERCADO_PAGO_PUBLIC_CONFIG };
  }
  const r = raw as Record<string, unknown>;
  const cvu = typeof r.cvu === 'string' && r.cvu.trim() ? r.cvu.trim() : null;
  const alias = typeof r.alias === 'string' && r.alias.trim() ? r.alias.trim() : null;
  const holder = typeof r.holder === 'string' && r.holder.trim() ? r.holder.trim() : null;
  const note = typeof r.note === 'string' && r.note.trim() ? r.note.trim() : null;
  const updatedAt = typeof r.updatedAt === 'string' ? r.updatedAt : null;
  return {
    cvu,
    alias,
    holder,
    note,
    configured: Boolean(cvu || alias),
    updatedAt
  };
}

export function renderMercadoPagoDetailsHtml(
  config: MercadoPagoPublicConfig,
  prefix: 'wallet' | 'checkout'
): string {
  if (!config.configured) {
    return '<p class="mp-empty-note">El administrador todavía no configuró el CVU/Alias de Mercado Pago.</p>';
  }

  const rows: string[] = [];
  if (config.holder) {
    rows.push(
      `<div class="mp-data-row"><div><small>Titular</small><b>${escapeHtml(config.holder)}</b></div></div>`
    );
  }
  if (config.cvu) {
    rows.push(
      `<div class="mp-data-row"><div><small>CVU / CBU</small><code>${escapeHtml(config.cvu)}</code></div>` +
        `<button type="button" class="secondary-btn" data-mp-copy="${escapeHtml(config.cvu)}" data-mp-label="CVU" id="${prefix}CopyMpCvu">Copiar CVU</button></div>`
    );
  }
  if (config.alias) {
    rows.push(
      `<div class="mp-data-row"><div><small>Alias</small><code>${escapeHtml(config.alias)}</code></div>` +
        `<button type="button" class="secondary-btn" data-mp-copy="${escapeHtml(config.alias)}" data-mp-label="Alias" id="${prefix}CopyMpAlias">Copiar Alias</button></div>`
    );
  }
  if (config.note) {
    rows.push(`<p class="mp-extra-note">${escapeHtml(config.note)}</p>`);
  }
  return rows.join('');
}

async function readJsonSafe(response: Response): Promise<Record<string, unknown> | null> {
  if (!response.headers.get('content-type')?.includes('application/json')) return null;
  try {
    const payload = (await response.json()) as unknown;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    return payload as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function fetchMercadoPagoConfig(
  fetchImpl: typeof fetch = fetch
): Promise<MercadoPagoPublicConfig> {
  try {
    const response = await fetchImpl(API_ENDPOINTS.mercadoPagoConfig, { cache: 'no-store' });
    if (!response.ok) return { ...DEFAULT_MERCADO_PAGO_PUBLIC_CONFIG };
    const body = await readJsonSafe(response);
    return normalizeMercadoPagoPayload(body);
  } catch {
    return { ...DEFAULT_MERCADO_PAGO_PUBLIC_CONFIG };
  }
}

export async function fetchAdminMercadoPagoConfig(
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; config: MercadoPagoPublicConfig } | { ok: false; message: string }> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión.' };
  let response: Response;
  try {
    response = await fetchImpl(API_ENDPOINTS.adminMercadoPago, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store'
    });
  } catch {
    return { ok: false, message: 'No se pudo conectar con la configuración de Mercado Pago.' };
  }

  const body = await readJsonSafe(response);
  if (!body) {
    return {
      ok: false,
      message: 'Requiere ejecutar el Worker de Cloudflare (npm run dev:cloudflare) o estar desplegado en Cloudflare.'
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      message: typeof body.error === 'string' ? body.error : 'No se pudo cargar Mercado Pago.'
    };
  }
  return { ok: true, config: normalizeMercadoPagoPayload(body.config) };
}

export async function saveAdminMercadoPagoConfig(
  accessToken: string,
  payload: { cvu: string; alias: string; holder: string; note: string },
  fetchImpl: typeof fetch = fetch
): Promise<
  | { ok: true; config: MercadoPagoPublicConfig; message: string }
  | { ok: false; message: string }
> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión.' };
  let response: Response;
  try {
    response = await fetchImpl(API_ENDPOINTS.adminMercadoPago, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({ action: 'save_mercadopago', ...payload })
    });
  } catch {
    return { ok: false, message: 'No se pudo guardar la configuración de Mercado Pago.' };
  }

  const body = await readJsonSafe(response);
  if (!body) return { ok: false, message: 'Respuesta inválida del servidor.' };
  if (!response.ok) {
    return {
      ok: false,
      message: typeof body.error === 'string' ? body.error : 'No se pudo guardar Mercado Pago.'
    };
  }
  return {
    ok: true,
    config: normalizeMercadoPagoPayload(body.config),
    message: typeof body.message === 'string' ? body.message : 'Datos guardados.'
  };
}

export async function uploadDepositReceipt(
  accessToken: string,
  input: { depositId: string; file: File; reference?: string },
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; receiptPath: string; message: string } | { ok: false; message: string }> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión para subir tu comprobante.' };
  const formData = new FormData();
  formData.append('mode', 'deposit');
  formData.append('depositId', input.depositId);
  if (input.reference) formData.append('reference', input.reference);
  formData.append('file', input.file);

  let response: Response;
  try {
    response = await fetchImpl(API_ENDPOINTS.mercadoPagoReceipt, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: formData
    });
  } catch {
    return { ok: false, message: 'No se pudo conectar para subir el comprobante.' };
  }

  const body = await readJsonSafe(response);
  if (!body) return { ok: false, message: 'Respuesta inválida al subir el comprobante.' };
  if (!response.ok || typeof body.receiptPath !== 'string') {
    return {
      ok: false,
      message: typeof body.error === 'string' ? body.error : 'No se pudo subir el comprobante.'
    };
  }
  return {
    ok: true,
    receiptPath: body.receiptPath,
    message: typeof body.message === 'string' ? body.message : 'Comprobante enviado.'
  };
}

export async function submitMercadoPagoOrder(
  accessToken: string,
  input: {
    idempotencyKey: string;
    items: WalletPurchaseItemInput[];
    file: File;
  },
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; receiptPath: string; message: string } | { ok: false; message: string }> {
  if (!accessToken) {
    return { ok: false, message: 'Inicia sesión en Mi cuenta para enviar tu pedido.' };
  }
  const formData = new FormData();
  formData.append('mode', 'order');
  formData.append('idempotencyKey', input.idempotencyKey);
  formData.append('items', JSON.stringify(input.items));
  formData.append('file', input.file);

  let response: Response;
  try {
    response = await fetchImpl(API_ENDPOINTS.mercadoPagoReceipt, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: formData
    });
  } catch {
    return { ok: false, message: 'No se pudo conectar para enviar el pedido.' };
  }

  const body = await readJsonSafe(response);
  if (!body) return { ok: false, message: 'Respuesta inválida del servidor.' };
  if (!response.ok) {
    return {
      ok: false,
      message: typeof body.error === 'string' ? body.error : 'No se pudo registrar el pedido.'
    };
  }
  return {
    ok: true,
    receiptPath: typeof body.receiptPath === 'string' ? body.receiptPath : '',
    message:
      typeof body.message === 'string'
        ? body.message
        : 'Pedido recibido con comprobante. Pendiente de verificación.'
  };
}

export async function fetchSignedReceiptUrl(
  accessToken: string,
  receiptPath: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; signedUrl: string } | { ok: false; message: string }> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión para ver el comprobante.' };
  let response: Response;
  try {
    response = await fetchImpl(
      `${API_ENDPOINTS.mercadoPagoReceipt}?path=${encodeURIComponent(receiptPath)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store'
      }
    );
  } catch {
    return { ok: false, message: 'No se pudo obtener el comprobante.' };
  }

  const body = await readJsonSafe(response);
  if (!body || !response.ok || typeof body.signedUrl !== 'string') {
    return {
      ok: false,
      message:
        typeof body?.error === 'string' ? body.error : 'No se pudo abrir el comprobante.'
    };
  }
  return { ok: true, signedUrl: body.signedUrl };
}

export async function openSignedReceipt(
  accessToken: string,
  receiptPath: string,
  onError?: (message: string) => void
): Promise<void> {
  const res = await fetchSignedReceiptUrl(accessToken, receiptPath);
  if (!res.ok) {
    onError?.(res.message);
    return;
  }
  window.open(res.signedUrl, '_blank', 'noopener,noreferrer');
}
