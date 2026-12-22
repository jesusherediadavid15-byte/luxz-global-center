import type { AdminMetricsPayload } from './admin-client';
import { escapeHtml as safe } from './html-escape';

function fmtUsdt(value: number): string {
  return `${Number(value || 0).toFixed(2)} USDT`;
}

export function renderAdminMetricsHtml(metrics: AdminMetricsPayload | null): string {
  if (!metrics) {
    return '<p class="admin-empty">Sin métricas disponibles todavía.</p>';
  }

  const paidOrders =
    metrics.sales.verifiedOrders + metrics.sales.processingOrders + metrics.sales.completedOrders;

  const cards = [
    {
      label: 'Ventas verificadas',
      value: fmtUsdt(metrics.sales.verifiedSalesUsdt),
      sub: `${paidOrders} pedido(s) pagos`
    },
    {
      label: 'Ventas completadas',
      value: fmtUsdt(metrics.sales.completedSalesUsdt),
      sub: `${metrics.sales.completedOrders} entregado(s)`
    },
    {
      label: 'Saldo en monederos',
      value: fmtUsdt(metrics.users.totalBalanceUsdt),
      sub: `${metrics.users.positiveBalanceCount} con saldo > 0`
    },
    {
      label: 'Usuarios registrados',
      value: String(metrics.users.total),
      sub: `${metrics.sales.totalOrders} pedido(s) totales`
    },
    {
      label: 'Depósitos pendientes',
      value: fmtUsdt(metrics.deposits.pendingUsdt),
      sub: `${metrics.deposits.pendingCount} por revisar`
    },
    {
      label: 'Reembolsos',
      value: fmtUsdt(metrics.sales.refundedUsdt),
      sub: `${metrics.sales.refundedOrders} reembolso(s)`
    }
  ];

  return cards
    .map(
      (card) =>
        `<article class="admin-kpi">` +
        `<span class="admin-kpi-label">${safe(card.label)}</span>` +
        `<strong class="admin-kpi-value">${safe(card.value)}</strong>` +
        `<small class="admin-kpi-sub">${safe(card.sub)}</small>` +
        `</article>`
    )
    .join('');
}

export function renderAdminUsersHtml(metrics: AdminMetricsPayload | null): string {
  const rows = metrics?.users.rows ?? [];
  if (!rows.length) {
    return '<p>No hay usuarios registrados todavía.</p>';
  }

  return rows
    .map((user) => {
      const displayName = user.username ? user.username : `Usuario ${user.id.slice(0, 8)}`;
      const joined = user.createdAt
        ? ` · Alta: ${new Date(user.createdAt).toLocaleDateString('es-AR')}`
        : '';
      return (
        `<div class="account-row admin-user-row">` +
        `<div><b>${safe(displayName)}</b>` +
        `<small>${user.ordersCount} compra(s) · Gastado: ${safe(fmtUsdt(user.spentUsdt))}${safe(joined)}</small></div>` +
        `<strong class="admin-user-balance">${safe(fmtUsdt(user.balanceUsdt))}</strong>` +
        `</div>`
      );
    })
    .join('');
}
