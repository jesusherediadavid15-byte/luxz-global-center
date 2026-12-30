import { escapeHtml as safe } from './html-escape';
import { loadAdminPricing, submitAdminPricing, type AdminPriceRow, type AdminRateRow } from './admin-pricing-client';

export function createAdminPricingController(deps: { getAccessToken: () => Promise<string> }) {
  let visible = false;

  const setStatus = (text: string): void => {
    const el = document.getElementById('adminPricingStatus');
    if (el) el.textContent = text;
  };

  function setVisible(next: boolean): void {
    visible = next;
    const section = document.getElementById('adminPricingSection');
    if (section) section.hidden = !visible;
  }

  async function load(): Promise<void> {
    if (!visible) return;
    setStatus('Cargando configuración…');
    const token = await deps.getAccessToken();
    const body = await loadAdminPricing(token);
    if (!body) {
      setStatus('No se pudo cargar la configuración.');
      return;
    }
    const rates = Array.isArray(body.rates) ? body.rates as AdminRateRow[] : [];
    for (const currency of ['ARS', 'VES', 'COP'] as const) {
      const input = document.getElementById(`adminRate${currency}`) as HTMLInputElement | null;
      const row = rates.find((item) => item.currency === currency);
      if (input) input.value = row ? String(row.rate) : '';
    }
    const prices = Array.isArray(body.prices) ? body.prices as AdminPriceRow[] : [];
    const list = document.getElementById('adminPriceList');
    if (list) {
      list.innerHTML = prices.length
        ? prices.map((row) => `<div class="account-row"><b>${safe(row.sku)}</b><small>${row.mode === 'manual' ? 'Manual' : 'Automático'} · ${row.sale_usdt === null ? 'Sin precio' : `${Number(row.sale_usdt).toFixed(2)} USDT`} · ${row.is_active ? 'Activo' : 'Inactivo'}</small></div>`).join('')
        : '<p>Sin productos configurados.</p>';
    }
    const sync = body.sync && typeof body.sync === 'object' ? body.sync as Record<string, unknown> : null;
    const frequency = document.getElementById('adminSyncFrequency') as HTMLSelectElement | null;
    if (frequency && sync) frequency.value = sync.frequency_hours === null ? 'manual' : String(sync.frequency_hours);
    const margin = document.getElementById('adminCommercialMargin') as HTMLInputElement | null;
    if (margin && sync) margin.value = String(sync.margin_percent ?? 3);
    const status = document.getElementById('adminSyncStatus');
    if (status) {
      const last = sync?.last_sync_at ? `Última sincronización: ${new Date(String(sync.last_sync_at)).toLocaleString('es-AR')}` : 'Sin sincronizaciones todavía';
      const next = sync?.next_sync_at ? ` · Próxima: ${new Date(String(sync.next_sync_at)).toLocaleString('es-AR')}` : '';
      const state = sync?.last_status === 'success' ? 'Exitosa' : sync?.last_status === 'error' ? 'Con errores' : 'Pendiente';
      status.textContent = `${last}${next} · Estado: ${state}`;
    }
    const history = Array.isArray(body.history) ? body.history as Array<Record<string, unknown>> : [];
    const historyEl = document.getElementById('adminSyncHistory');
    if (historyEl) {
      historyEl.innerHTML = history.length
        ? history.map((row) => `<div class="account-row"><b>${safe(String(row.status))}</b><small>${safe(String(row.started_at))} · ${Number(row.products_updated ?? 0)} actualizados · ${Number(row.products_errors ?? 0)} errores</small></div>`).join('')
        : '<p>Sin historial todavía.</p>';
    }
    setStatus('Configuración cargada.');
  }

  document.getElementById('adminSaveRatesButton')?.addEventListener('click', async () => {
    const rates = ['ARS', 'VES', 'COP'].map((currency) => ({
      currency,
      rate: Number((document.getElementById(`adminRate${currency}`) as HTMLInputElement | null)?.value)
    }));
    const token = await deps.getAccessToken();
    const result = await submitAdminPricing(token, { action: 'save_rates', rates });
    setStatus(result.message);
  });

  document.getElementById('adminSavePriceButton')?.addEventListener('click', async () => {
    const sku = (document.getElementById('adminPriceSku') as HTMLInputElement | null)?.value.trim() ?? '';
    const mode = (document.getElementById('adminPriceMode') as HTMLSelectElement | null)?.value ?? 'automatic';
    const manualUsdt = Number((document.getElementById('adminPriceUsdt') as HTMLInputElement | null)?.value);
    const isActive = (document.getElementById('adminPriceActive') as HTMLInputElement | null)?.checked ?? true;
    const token = await deps.getAccessToken();
    const result = await submitAdminPricing(token, {
      action: 'save_price',
      sku,
      mode,
      manualUsdt,
      isActive
    });
    setStatus(result.message);
    if (result.ok) await load();
  });

  document.getElementById('adminSyncFrequency')?.addEventListener('change', async (event) => {
    const value = (event.currentTarget as HTMLSelectElement).value;
    const token = await deps.getAccessToken();
    const result = await submitAdminPricing(token, {
      action: 'save_sync',
      frequencyHours: value === 'manual' ? null : Number(value),
      marginPercent: Number((document.getElementById('adminCommercialMargin') as HTMLInputElement | null)?.value ?? 3)
    });
    setStatus(result.message);
  });

  document.getElementById('adminSyncNowButton')?.addEventListener('click', async () => {
    const token = await deps.getAccessToken();
    setStatus('Sincronizando…');
    const result = await submitAdminPricing(token, { action: 'sync_now' });
    setStatus(result.message);
    if (result.ok) await load();
  });

  return { setVisible, load };
}
