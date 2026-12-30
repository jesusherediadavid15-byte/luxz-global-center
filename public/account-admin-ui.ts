import type { SupabaseClient } from '@supabase/supabase-js';
import {
  fetchAdminDashboard,
  submitAdminAction,
  type AdminActionPayload
} from './admin-client';
import { createOwnerCatalogController } from './admin-catalog-ui';
import { renderAdminMetricsHtml, renderAdminUsersHtml } from './admin-dashboard-view';
import { createAdminGemsController } from './admin-gems-ui';
import { createAdminMercadoPagoController } from './admin-mercadopago-ui';
import { createAdminThemeController } from './admin-theme-ui';
import { createAdminPricingController } from './admin-pricing-ui';
import { escapeHtml as safe } from './html-escape';
import { openSignedReceipt } from './mercadopago-client';

export type AccountAdminController = {
  checkAccess: (userId: string) => Promise<void>;
  loadDashboard: () => Promise<void>;
  reset: () => void;
};

function formatPlayerData(data: Record<string, string> | null): string {
  if (!data || typeof data !== 'object') return '';
  const parts = Object.entries(data)
    .filter(([, value]) => Boolean(value))
    .map(([key, value]) => `${safe(key)}: ${safe(value)}`);
  return parts.length ? ` · ${parts.join(' | ')}` : '';
}

export function createAccountAdminController(deps: {
  getClient: () => SupabaseClient | null;
  hasUser: () => boolean;
  setMessage: (id: string, text: string) => void;
  onMutated: () => Promise<void>;
}): AccountAdminController {
  let isAdmin = false;

  const getAccessToken = async (): Promise<string> => {
    const client = deps.getClient();
    if (!client) return '';
    const {
      data: { session }
    } = await client.auth.getSession();
    return session?.access_token ?? '';
  };

  const adminTheme = createAdminThemeController({
    getAccessToken,
    onThemeUpdated: (theme) => {
      window.dispatchEvent(new CustomEvent('lgc:site-theme-updated', { detail: theme }));
    }
  });

  const adminMercadoPago = createAdminMercadoPagoController({
    getAccessToken,
    onConfigUpdated: (config) => {
      window.dispatchEvent(new CustomEvent('lgc:mp-config-updated', { detail: config }));
    }
  });

  const adminGems = createAdminGemsController({
    getAccessToken,
    onGemsUpdated: () => {
      window.dispatchEvent(new CustomEvent('lgc:catalog-refresh'));
    }
  });

  const ownerCatalog = createOwnerCatalogController({
    getAccessToken,
    onCatalogUpdated: () => {
      window.dispatchEvent(new CustomEvent('lgc:catalog-refresh'));
    }
  });

  const ownerPricing = createAdminPricingController({ getAccessToken });

  function reset(): void {
    isAdmin = false;
    adminTheme.setVisible(false);
    adminMercadoPago.setVisible(false);
    adminGems.setVisible(false);
    ownerCatalog.setVisible(false);
    ownerPricing.setVisible(false);
    const adminTab = document.getElementById('tab-admin-button');
    if (adminTab) adminTab.hidden = true;
    const adminPanel = document.getElementById('tab-admin');
    if (adminPanel) adminPanel.hidden = true;
  }

  async function checkAccess(userId: string): Promise<void> {
    const client = deps.getClient();
    const adminTab = document.getElementById('tab-admin-button');
    if (!adminTab || !client) return;

    const { data, error } = await client
      .from('admin_users')
      .select('role')
      .eq('user_id', userId)
      .maybeSingle();

    isAdmin = !error && Boolean((data as { role?: string } | null)?.role);
    adminTab.hidden = !isAdmin;
    if (isAdmin) await loadDashboard();
  }

  async function loadDashboard(): Promise<void> {
    const client = deps.getClient();
    if (!isAdmin || !client || !deps.hasUser()) return;
    const depositsEl = document.getElementById('adminDepositsList');
    const ordersEl = document.getElementById('adminOrdersList');
    if (!depositsEl || !ordersEl) return;

    deps.setMessage('adminStatus', 'Cargando operaciones…');
    const {
      data: { session }
    } = await client.auth.getSession();
    const res = await fetchAdminDashboard(session?.access_token ?? '');
    if (!res.ok) {
      deps.setMessage('adminStatus', res.message);
      return;
    }

    const metricsEl = document.getElementById('adminMetricsGrid');
    const usersEl = document.getElementById('adminUsersList');
    if (metricsEl) metricsEl.innerHTML = renderAdminMetricsHtml(res.metrics);
    if (usersEl) usersEl.innerHTML = renderAdminUsersHtml(res.metrics);

    deps.setMessage(
      'adminStatus',
      `Rol activo: ${res.role} · ${res.deposits.length} depósitos · ${res.orders.length} pedidos`
    );

    adminTheme.setVisible(true);
    void adminTheme.load();

    adminMercadoPago.setVisible(true);
    void adminMercadoPago.load();

    adminGems.setVisible(true);
    void adminGems.load();

    const isOwner = res.role === 'owner';
    ownerCatalog.setVisible(isOwner);
    ownerPricing.setVisible(isOwner);
    if (isOwner) {
      void ownerCatalog.load();
      void ownerPricing.load();
    }

    depositsEl.innerHTML = res.deposits.length
      ? res.deposits
          .map((deposit) => {
            const pending = deposit.status === 'pendiente';
            const hasReceipt = Boolean(deposit.receipt_path);
            const actions: string[] = [];
            if (hasReceipt && deposit.receipt_path) {
              actions.push(
                `<button type="button" class="secondary-btn" data-view-receipt="${safe(deposit.receipt_path)}">Ver comprobante</button>`
              );
            }
            if (pending) {
              actions.push(
                `<button type="button" class="secondary-btn" data-admin-deposit="${safe(deposit.id)}" data-decision="aprobado">Aprobar</button>`
              );
              actions.push(
                `<button type="button" class="secondary-btn btn-danger" data-admin-deposit="${safe(deposit.id)}" data-decision="rechazado">Rechazar</button>`
              );
            }
            return (
              `<div class="account-row"><b>${Number(deposit.amount_usdt).toFixed(2)} USDT · ${safe(deposit.method)} (${safe(deposit.status)})</b>` +
              `<small>${safe(deposit.country)}` +
              `${deposit.deposit_code ? ` · ${safe(deposit.deposit_code)}` : ''}` +
              `${deposit.payment_reference ? ` · Ref.: ${safe(deposit.payment_reference)}` : ''}` +
              `${hasReceipt ? ' · Comprobante adjunto' : ''}` +
              ` · ${new Date(deposit.created_at).toLocaleString('es-AR')}</small>` +
              `${actions.length ? `<div class="admin-row-actions">${actions.join('')}</div>` : ''}</div>`
            );
          })
          .join('')
      : '<p>Sin depósitos registrados.</p>';

    ordersEl.innerHTML = res.orders.length
      ? res.orders
          .map((order) => {
            const actions: string[] = [];
            if (order.receipt_path) {
              actions.push(
                `<button type="button" class="secondary-btn" data-view-receipt="${safe(order.receipt_path)}">Ver comprobante</button>`
              );
            }
            if (order.status === 'pendiente') {
              actions.push(
                `<button type="button" class="secondary-btn" data-admin-order="${safe(order.id)}" data-status="pago_verificado">Aprobar pago</button>`
              );
              actions.push(
                `<button type="button" class="secondary-btn btn-danger" data-admin-order="${safe(order.id)}" data-status="cancelado">Cancelar</button>`
              );
            } else if (order.status === 'pago_verificado') {
              actions.push(
                `<button type="button" class="secondary-btn" data-admin-order="${safe(order.id)}" data-status="en_proceso">En proceso</button>`
              );
              actions.push(
                `<button type="button" class="secondary-btn" data-admin-order="${safe(order.id)}" data-status="completado">Completado</button>`
              );
              actions.push(
                `<button type="button" class="secondary-btn btn-danger" data-admin-order="${safe(order.id)}" data-status="reembolsado">Reembolsar</button>`
              );
            } else if (order.status === 'en_proceso') {
              actions.push(
                `<button type="button" class="secondary-btn" data-admin-order="${safe(order.id)}" data-status="completado">Completado</button>`
              );
              actions.push(
                `<button type="button" class="secondary-btn btn-danger" data-admin-order="${safe(order.id)}" data-status="reembolsado">Reembolsar</button>`
              );
            } else if (order.status === 'completado') {
              actions.push(
                `<button type="button" class="secondary-btn btn-danger" data-admin-order="${safe(order.id)}" data-status="reembolsado">Reembolsar</button>`
              );
            }

            return (
              `<div class="account-row"><b>${safe(order.game_name)} · ${safe(order.product_name)} (${safe(order.status)})</b>` +
              `<small>${Number(order.total_usdt).toFixed(2)} USDT` +
              `${order.payment_method ? ` · ${safe(order.payment_method)}` : ''}` +
              `${order.sku ? ` · ${safe(order.sku)}` : ''}` +
              `${formatPlayerData(order.player_data)}` +
              ` · ${new Date(order.created_at).toLocaleString('es-AR')}</small>` +
              `${actions.length ? `<div class="admin-row-actions">${actions.join('')}</div>` : ''}` +
              `</div>`
            );
          })
          .join('')
      : '<p>Sin pedidos registrados.</p>';
  }

  async function runAction(
    payload: AdminActionPayload,
    button?: HTMLButtonElement
  ): Promise<void> {
    const client = deps.getClient();
    if (!isAdmin || !client || !deps.hasUser()) return;
    const original = button?.textContent ?? '';
    if (button) {
      button.disabled = true;
      button.textContent = 'Aplicando…';
    }
    try {
      const {
        data: { session }
      } = await client.auth.getSession();
      const res = await submitAdminAction(session?.access_token ?? '', payload);
      deps.setMessage('adminStatus', res.message);
      if (res.ok) {
        await Promise.all([loadDashboard(), deps.onMutated()]);
      }
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = original;
      }
    }
  }

  document.getElementById('adminRefreshButton')?.addEventListener('click', () => {
    void loadDashboard();
  });

  document.getElementById('adminDepositsList')?.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) return;
    const receiptPath = target.dataset.viewReceipt;
    if (receiptPath) {
      void (async () => {
        const token = await getAccessToken();
        await openSignedReceipt(token, receiptPath, (msg) => deps.setMessage('adminStatus', msg));
      })();
      return;
    }
    const depositId = target.dataset.adminDeposit;
    const decision = target.dataset.decision as 'aprobado' | 'rechazado' | undefined;
    if (!depositId || !decision) return;
    if (decision === 'rechazado' && !confirm('¿Confirmas rechazar este depósito?')) return;
    const reference =
      decision === 'rechazado'
        ? prompt('Motivo del rechazo (opcional):') ?? undefined
        : undefined;
    void runAction({ action: 'review_deposit', depositId, decision, reference }, target);
  });

  document.getElementById('adminOrdersList')?.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) return;
    const receiptPath = target.dataset.viewReceipt;
    if (receiptPath) {
      void (async () => {
        const token = await getAccessToken();
        await openSignedReceipt(token, receiptPath, (msg) => deps.setMessage('adminStatus', msg));
      })();
      return;
    }
    const orderId = target.dataset.adminOrder;
    const status = target.dataset.status as
      | 'pago_verificado'
      | 'cancelado'
      | 'en_proceso'
      | 'completado'
      | 'reembolsado'
      | undefined;
    if (!orderId || !status) return;
    if (
      status === 'reembolsado' &&
      !confirm('¿Confirmas reembolsar este pedido al saldo del usuario?')
    ) {
      return;
    }
    if (status === 'cancelado' && !confirm('¿Confirmas cancelar este pedido?')) {
      return;
    }
    void runAction({ action: 'update_order', orderId, status }, target);
  });

  return { checkAccess, loadDashboard, reset };
}
