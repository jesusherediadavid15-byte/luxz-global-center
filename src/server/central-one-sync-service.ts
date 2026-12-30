import {
  listPriceOverrides,
  recordSyncHistory,
  saveSyncSettings,
  upsertPriceOverride,
  type SyncSettingsRow
} from './admin-pricing-repo.ts';
import { calculatePublicPriceUsdt, fetchCentralOneCatalog } from './centralone-catalog-service.ts';
import { CENTRALONE_STORE_MAP } from './centralone-store-map.ts';
import type { SupabaseAdminConfig } from './supabase-http.ts';

type RawCatalogItem = {
  sku?: unknown;
  reseller_price?: unknown;
  in_stock?: unknown;
};

function readRawItems(payload: unknown): RawCatalogItem[] {
  if (!payload || typeof payload !== 'object') return [];
  const record = payload as Record<string, unknown>;
  return Array.isArray(record.items) ? (record.items as RawCatalogItem[]) : [];
}

export async function runCentralOneSync(
  config: SupabaseAdminConfig,
  apiKey: string,
  settings: SyncSettingsRow,
  fetchImpl: typeof fetch = fetch
): Promise<{ checked: number; updated: number; errors: number }> {
  const startedAt = new Date();
  let checked = 0;
  let updated = 0;
  let errors = 0;

  try {
    const [raw, existing] = await Promise.all([
      fetchCentralOneCatalog(apiKey, fetchImpl),
      listPriceOverrides(config)
    ]);
    const existingBySku = new Map(existing.map((row) => [row.sku, row]));
    const rawBySku = new Map(
      readRawItems(raw)
        .filter((item): item is RawCatalogItem & { sku: string } => typeof item.sku === 'string')
        .map((item) => [item.sku, item])
    );

    for (const mapping of CENTRALONE_STORE_MAP) {
      const rawItem = rawBySku.get(mapping.sku);
      if (!rawItem) continue;
      checked += 1;
      const previous = existingBySku.get(mapping.sku);
      if (previous?.mode === 'manual') continue;

      const saleUsdt = calculatePublicPriceUsdt(rawItem.reseller_price, settings.margin_percent);
      if (saleUsdt === null) {
        errors += 1;
        continue;
      }
      const cost = typeof rawItem.reseller_price === 'number'
        ? rawItem.reseller_price
        : Number(rawItem.reseller_price);
      const changed = previous?.sale_usdt !== saleUsdt || previous?.central_one_cost_usdt !== cost;
      if (changed || !previous) {
        await upsertPriceOverride(config, {
          sku: mapping.sku,
          mode: 'automatic',
          automatic_usdt: saleUsdt,
          sale_usdt: saleUsdt,
          central_one_cost_usdt: Number.isFinite(cost) ? cost : null,
          is_active: rawItem.in_stock !== false,
          last_synced_at: startedAt.toISOString(),
          updated_at: new Date().toISOString()
        });
        updated += 1;
      }
    }

    const finishedAt = new Date();
    const nextSyncAt = settings.frequency_hours
      ? new Date(finishedAt.getTime() + settings.frequency_hours * 60 * 60 * 1000)
      : null;
    await saveSyncSettings(config, {
      last_sync_at: finishedAt.toISOString(),
      next_sync_at: nextSyncAt?.toISOString() ?? null,
      last_status: 'success',
      last_error: errors ? `${errors} producto(s) tuvieron errores.` : null,
      updated_at: finishedAt.toISOString()
    });
    await recordSyncHistory(config, {
      started_at: startedAt.toISOString(),
      finished_at: finishedAt.toISOString(),
      status: 'success',
      products_checked: checked,
      products_updated: updated,
      products_errors: errors,
      error_message: errors ? `${errors} producto(s) tuvieron errores.` : null
    });
    return { checked, updated, errors };
  } catch (error) {
    const finishedAt = new Date();
    const message = error instanceof Error ? error.message : 'Error desconocido.';
    await saveSyncSettings(config, {
      last_sync_at: finishedAt.toISOString(),
      last_status: 'error',
      last_error: message,
      updated_at: finishedAt.toISOString()
    }).catch(() => undefined);
    await recordSyncHistory(config, {
      started_at: startedAt.toISOString(),
      finished_at: finishedAt.toISOString(),
      status: 'error',
      products_checked: checked,
      products_updated: updated,
      products_errors: errors + 1,
      error_message: message
    }).catch(() => undefined);
    throw error;
  }
}
