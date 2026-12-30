import { API_ENDPOINTS } from './api-endpoints';

export type AdminRateRow = { currency: 'ARS' | 'VES' | 'COP'; rate: number; updated_at: string };
export type AdminPriceRow = {
  sku: string;
  mode: 'automatic' | 'manual';
  manual_usdt: number | null;
  sale_usdt: number | null;
  central_one_cost_usdt: number | null;
  is_active: boolean;
  last_synced_at: string | null;
};

async function readBody(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const body = await response.json();
    return body && typeof body === 'object' ? body as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export async function loadAdminPricing(token: string): Promise<Record<string, unknown> | null> {
  const response = await fetch(API_ENDPOINTS.adminPricing, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store'
  });
  return readBody(response);
}

export async function submitAdminPricing(token: string, payload: Record<string, unknown>): Promise<{ ok: boolean; message: string }> {
  const response = await fetch(API_ENDPOINTS.adminPricing, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const body = await readBody(response);
  return {
    ok: response.ok,
    message: typeof body?.message === 'string' ? body.message : typeof body?.error === 'string' ? body.error : 'Operación no disponible.'
  };
}
