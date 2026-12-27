import {
  deleteAdminSkuGemRule,
  fetchAdminGemsConfig,
  formatBonusGemsLabel,
  saveAdminGlobalGemsRate,
  saveAdminSkuGemRule,
  type AdminGemCatalogItem,
  type AdminSkuGemRule
} from './gems-client';
import { escapeHtml as safe } from './html-escape';

export type AdminGemsController = {
  setVisible: (visible: boolean) => void;
  load: () => Promise<void>;
};

export function createAdminGemsController(deps: {
  getAccessToken: () => Promise<string>;
  onGemsUpdated: () => void;
}): AdminGemsController {
  let bound = false;
  let catalogItems: AdminGemCatalogItem[] = [];
  let rules: AdminSkuGemRule[] = [];

  const setStatus = (text: string): void => {
    const el = document.getElementById('adminGemsStatus');
    if (el) el.textContent = text;
  };

  const getControls = () => ({
    section: document.getElementById('adminGemsSection'),
    rateInput: document.getElementById('adminGemsPerUsdt') as HTMLInputElement | null,
    saveRateBtn: document.getElementById('adminSaveGemsRateButton') as HTMLButtonElement | null,
    skuFilter: document.getElementById('adminGemSkuFilter') as HTMLInputElement | null,
    skuSelect: document.getElementById('adminGemSkuSelect') as HTMLSelectElement | null,
    bonusInput: document.getElementById('adminGemBonusInput') as HTMLInputElement | null,
    redeemEnabled: document.getElementById('adminGemRedeemEnabled') as HTMLInputElement | null,
    redeemOverride: document.getElementById('adminGemRedeemOverride') as HTMLInputElement | null,
    saveRuleBtn: document.getElementById('adminSaveSkuGemButton') as HTMLButtonElement | null,
    rulesList: document.getElementById('adminGemRulesList')
  });

  function renderSkuOptions(): void {
    const c = getControls();
    if (!c.skuSelect) return;
    const prev = c.skuSelect.value;
    const q = (c.skuFilter?.value ?? '').trim().toLowerCase();
    const matches = catalogItems.filter((item) => {
      if (!q) return true;
      return `${item.gameName} ${item.name} ${item.sku}`.toLowerCase().includes(q);
    });
    c.skuSelect.innerHTML = matches.length
      ? matches
          .map(
            (item) =>
              `<option value="${safe(item.sku)}">${safe(item.gameName)} · ${safe(item.name)} (${safe(item.sku)})</option>`
          )
          .join('')
      : '<option value="">Sin coincidencias</option>';
    if (matches.some((m) => m.sku === prev)) c.skuSelect.value = prev;
  }

  function fillFormFromSku(sku: string): void {
    const c = getControls();
    const rule = rules.find((r) => r.sku === sku);
    if (c.bonusInput) c.bonusInput.value = String(rule?.bonusGems ?? 0);
    if (c.redeemEnabled) c.redeemEnabled.checked = rule ? rule.redeemEnabled : true;
    if (c.redeemOverride) {
      c.redeemOverride.value = rule?.redeemGemsOverride ? String(rule.redeemGemsOverride) : '';
    }
  }

  function renderRulesList(): void {
    const { rulesList } = getControls();
    if (!rulesList) return;
    const bySku = new Map(catalogItems.map((item) => [item.sku, item]));
    rulesList.innerHTML = rules.length
      ? rules
          .map((rule) => {
            const meta = bySku.get(rule.sku);
            const title = meta ? `${meta.gameName} · ${meta.name}` : rule.sku;
            const bonusText =
              rule.bonusGems > 0 ? formatBonusGemsLabel(rule.bonusGems) : 'Sin bono';
            const redeemText = !rule.redeemEnabled
              ? 'Canje desactivado'
              : rule.redeemGemsOverride
                ? `Canje manual: ${rule.redeemGemsOverride.toLocaleString('es-AR')} gemas`
                : 'Canje por tasa global';
            return (
              `<div class="account-row"><b>${safe(title)}</b>` +
              `<small>${safe(rule.sku)} · ${safe(bonusText)} · ${safe(redeemText)}</small>` +
              `<div class="admin-row-actions">` +
              `<button type="button" class="secondary-btn" data-gem-edit="${safe(rule.sku)}">Editar</button>` +
              `<button type="button" class="secondary-btn btn-danger" data-gem-delete="${safe(rule.sku)}">Quitar</button>` +
              `</div></div>`
            );
          })
          .join('')
      : '<p>Aún no hay bonos o reglas personalizadas asignadas.</p>';
  }

  async function load(): Promise<void> {
    const token = await deps.getAccessToken();
    if (!token) return;
    setStatus('Cargando bonos y canjes…');
    const res = await fetchAdminGemsConfig(token);
    if (!res.ok) {
      setStatus(res.message);
      return;
    }
    catalogItems = res.catalogItems;
    rules = res.rules;
    const c = getControls();
    if (c.rateInput) c.rateInput.value = String(res.settings.gemsPerUsdt);
    renderSkuOptions();
    if (c.skuSelect?.value) fillFormFromSku(c.skuSelect.value);
    renderRulesList();
    setStatus(
      `${rules.length} ${rules.length === 1 ? 'regla configurada' : 'reglas configuradas'}` +
        (res.settings.gemsPerUsdt > 0
          ? ` · Tasa: ${res.settings.gemsPerUsdt} gemas = 1 USDT`
          : ' · Tasa global desactivada')
    );
  }

  function bindEvents(): void {
    if (bound) return;
    bound = true;
    const c = getControls();

    c.skuFilter?.addEventListener('input', () => {
      renderSkuOptions();
      if (c.skuSelect?.value) fillFormFromSku(c.skuSelect.value);
    });

    c.skuSelect?.addEventListener('change', () => {
      if (c.skuSelect?.value) fillFormFromSku(c.skuSelect.value);
    });

    c.saveRateBtn?.addEventListener('click', async () => {
      const token = await deps.getAccessToken();
      if (!token) return;
      const rate = Number(c.rateInput?.value ?? 0);
      const original = c.saveRateBtn?.textContent ?? 'Guardar tasa';
      if (c.saveRateBtn) {
        c.saveRateBtn.disabled = true;
        c.saveRateBtn.textContent = 'Guardando…';
      }
      try {
        const res = await saveAdminGlobalGemsRate(token, rate);
        setStatus(res.message);
        if (res.ok) {
          deps.onGemsUpdated();
          await load();
        }
      } finally {
        if (c.saveRateBtn) {
          c.saveRateBtn.disabled = false;
          c.saveRateBtn.textContent = original;
        }
      }
    });

    c.saveRuleBtn?.addEventListener('click', async () => {
      const sku = c.skuSelect?.value ?? '';
      if (!sku) {
        setStatus('Selecciona una recarga primero.');
        return;
      }
      const token = await deps.getAccessToken();
      if (!token) return;
      const bonusGems = Number(c.bonusInput?.value ?? 0);
      const redeemEnabled = Boolean(c.redeemEnabled?.checked);
      const overrideText = (c.redeemOverride?.value ?? '').trim();
      const redeemGemsOverride = overrideText ? Number(overrideText) : null;

      const original = c.saveRuleBtn?.textContent ?? 'Guardar bono/canje';
      if (c.saveRuleBtn) {
        c.saveRuleBtn.disabled = true;
        c.saveRuleBtn.textContent = 'Guardando…';
      }
      try {
        const res = await saveAdminSkuGemRule(token, {
          sku,
          bonusGems,
          redeemEnabled,
          redeemGemsOverride
        });
        setStatus(res.message);
        if (res.ok) {
          deps.onGemsUpdated();
          await load();
        }
      } finally {
        if (c.saveRuleBtn) {
          c.saveRuleBtn.disabled = false;
          c.saveRuleBtn.textContent = original;
        }
      }
    });

    c.rulesList?.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLButtonElement)) return;
      const editSku = target.dataset.gemEdit;
      if (editSku) {
        if (c.skuFilter) c.skuFilter.value = '';
        renderSkuOptions();
        if (c.skuSelect) c.skuSelect.value = editSku;
        fillFormFromSku(editSku);
        c.bonusInput?.focus();
        return;
      }
      const deleteSku = target.dataset.gemDelete;
      if (deleteSku) {
        if (!confirm(`¿Quitar la regla de Luxz Gemas para ${deleteSku}?`)) return;
        void (async () => {
          const token = await deps.getAccessToken();
          if (!token) return;
          const res = await deleteAdminSkuGemRule(token, deleteSku);
          setStatus(res.message);
          if (res.ok) {
            deps.onGemsUpdated();
            await load();
          }
        })();
      }
    });
  }

  function setVisible(visible: boolean): void {
    const { section } = getControls();
    if (!section) return;
    section.hidden = !visible;
    if (visible) bindEvents();
  }

  return { setVisible, load };
}
