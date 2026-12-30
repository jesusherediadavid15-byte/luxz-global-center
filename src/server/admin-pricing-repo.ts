import { serviceHeaders, supabaseBaseUrl, type SupabaseAdminConfig } from './supabase-http.ts';

export type ExchangeRateRow = {
  currency: 'ARS' | 'VES' | 'COP';
  rate: number;
  updated_at: string;
};

export type PriceOverrideRow = {
  sku: string;
  mode: 'automatic' | 'manual';
  manual_usdt: number | null;
  automatic_usdt: number | null;
  sale_usdt: number | null;
  central_one_cost_usdt: number | null;
  is_active: boolean;
  last_synced_at: string | null;
  updated_at: string;
};

export type SyncSettingsRow = {
  id: boolean;
  frequency_hours: number | null;
  margin_percent: number;
  last_sync_at: string | null;
  next_sync_at: string | null;
  last_status: 'pending' | 'success' | 'error';
  last_error: string | null;
  updated_at: string;
};

export type SyncHistoryRow = {
  id: number;
  started_at: string;
  finished_at: string | null;
  status: 'success' | 'error';
  products_checked: number;
  products_updated: number;
  products_errors: number;
  error_message: string | null;
};

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function request<T>(config: SupabaseAdminConfig, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${supabaseBaseUrl(config.url)}${path}`, {
    ...init,
    headers: { ...serviceHeaders(config.serviceRoleKey), ...(init?.headers ?? {}) }
  });
  const body = await readJson(response);
  if (!response.ok) throw new Error(typeof body === 'object' && body && 'message' in body ? String((body as Record<string, unknown>).message) : `Supabase respondió ${response.status}`);
  return body as T;
}

export async function listExchangeRates(config: SupabaseAdminConfig): Promise<ExchangeRateRow[]> {
  return request<ExchangeRateRow[]>(config, '/rest/v1/exchange_rate_settings?select=currency,rate,updated_at&order=currency.asc');
}

export async function saveExchangeRates(config: SupabaseAdminConfig, rows: ExchangeRateRow[]): Promise<void> {
  await request(config, '/rest/v1/exchange_rate_settings?on_conflict=currency', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify(rows)
  });
}

export async function listPriceOverrides(config: SupabaseAdminConfig): Promise<PriceOverrideRow[]> {
  return request<PriceOverrideRow[]>(config, '/rest/v1/catalog_price_overrides?select=*&order=sku.asc');
}

export async function upsertPriceOverride(config: SupabaseAdminConfig, row: Partial<PriceOverrideRow> & { sku: string }): Promise<void> {
  await request(config, '/rest/v1/catalog_price_overrides?on_conflict=sku', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify(row)
  });
}

export async function listSyncSettings(config: SupabaseAdminConfig): Promise<SyncSettingsRow[]> {
  return request<SyncSettingsRow[]>(config, '/rest/v1/central_one_sync_settings?select=*&limit=1');
}

export async function saveSyncSettings(config: SupabaseAdminConfig, row: Partial<SyncSettingsRow>): Promise<void> {
  await request(config, '/rest/v1/central_one_sync_settings?id=eq.true', {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify(row)
  });
}

export async function listSyncHistory(config: SupabaseAdminConfig): Promise<SyncHistoryRow[]> {
  return request<SyncHistoryRow[]>(config, '/rest/v1/central_one_sync_history?select=*&order=id.desc&limit=50');
}

export async function recordSyncHistory(config: SupabaseAdminConfig, row: Omit<SyncHistoryRow, 'id'>): Promise<void> {
  await request(config, '/rest/v1/central_one_sync_history', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify(row)
  });
}
