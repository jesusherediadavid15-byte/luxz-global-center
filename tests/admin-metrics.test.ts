import { describe, expect, it } from 'vitest';
import {
  computeAdminMetricsFromRows,
  normalizeAdminMetrics
} from '../src/server/admin-metrics.ts';
import {
  renderAdminMetricsHtml,
  renderAdminUsersHtml
} from '../public/admin-dashboard-view.ts';

describe('admin dashboard metrics aggregation and view', () => {
  it('computes sales, deposits, users, and wallet balances accurately', () => {
    const metrics = computeAdminMetricsFromRows({
      profiles: [
        { id: 'u1', username: 'alice', created_at: '2026-12-01T10:00:00Z' },
        { id: 'u2', username: 'bob', created_at: '2026-12-02T10:00:00Z' }
      ],
      transactions: [
        { user_id: 'u1', amount_usdt: '10.00' },
        { user_id: 'u1', amount_usdt: '-2.50' },
        { user_id: 'u2', amount_usdt: '3.00' },
        { user_id: 'u2', amount_usdt: '-3.00' },
        { user_id: 'u3', amount_usdt: '1.25', created_at: '2026-12-03T10:00:00Z' }
      ],
      deposits: [
        { status: 'aprobado', amount_usdt: '10.00' },
        { status: 'pendiente', amount_usdt: '4.50' },
        { status: 'rechazado', amount_usdt: '2.00' }
      ],
      orders: [
        { user_id: 'u1', status: 'completado', total_usdt: '2.50' },
        { user_id: 'u2', status: 'pago_verificado', total_usdt: '3.00' },
        { user_id: 'u2', status: 'reembolsado', total_usdt: '1.00' },
        { user_id: 'u3', status: 'cancelado', total_usdt: '5.00' }
      ]
    });

    expect(metrics.sales).toEqual({
      totalOrders: 4,
      pendingOrders: 0,
      verifiedOrders: 1,
      processingOrders: 0,
      completedOrders: 1,
      refundedOrders: 1,
      canceledOrders: 1,
      verifiedSalesUsdt: 5.5,
      completedSalesUsdt: 2.5,
      refundedUsdt: 1
    });
    expect(metrics.deposits).toEqual({
      totalDeposits: 3,
      pendingCount: 1,
      pendingUsdt: 4.5,
      approvedCount: 1,
      approvedUsdt: 10,
      rejectedCount: 1
    });
    expect(metrics.users.total).toBe(3);
    expect(metrics.users.positiveBalanceCount).toBe(2);
    expect(metrics.users.totalBalanceUsdt).toBe(8.75);
    expect(metrics.users.rows[0]).toMatchObject({
      id: 'u1',
      username: 'alice',
      balanceUsdt: 7.5,
      ordersCount: 1,
      spentUsdt: 2.5
    });
  });

  it('normalizes empty or malformed RPC payloads safely', () => {
    expect(normalizeAdminMetrics(null)).toBeNull();
    expect(
      normalizeAdminMetrics({
        sales: { verifiedSalesUsdt: '12.34' },
        deposits: { pendingUsdt: '1.5' },
        users: {
          total: '2',
          positiveBalanceCount: 1,
          totalBalanceUsdt: '5.00',
          rows: [{ id: 'u1', username: '<img src=x>', balanceUsdt: '5.00', ordersCount: 1, spentUsdt: '2' }]
        }
      })
    ).toMatchObject({
      sales: { verifiedSalesUsdt: 12.34, completedSalesUsdt: 0 },
      deposits: { pendingUsdt: 1.5, approvedUsdt: 0 },
      users: { total: 2, positiveBalanceCount: 1, totalBalanceUsdt: 5 }
    });
  });

  it('renders KPI cards and escapes user names safely in dashboard HTML', () => {
    const metrics = computeAdminMetricsFromRows({
      profiles: [{ id: 'u1', username: '<script>xss</script>' }],
      transactions: [{ user_id: 'u1', amount_usdt: '4.20' }],
      deposits: [],
      orders: [{ user_id: 'u1', status: 'completado', total_usdt: '1.80' }]
    });

    const kpiHtml = renderAdminMetricsHtml(metrics);
    expect(kpiHtml).toContain('Ventas verificadas');
    expect(kpiHtml).toContain('1.80 USDT');
    expect(kpiHtml).toContain('4.20 USDT');

    const usersHtml = renderAdminUsersHtml(metrics);
    expect(usersHtml).not.toContain('<script>');
    expect(usersHtml).toContain('&lt;script&gt;xss&lt;/script&gt;');
    expect(renderAdminMetricsHtml(null)).toContain('Sin métricas');
  });
});
