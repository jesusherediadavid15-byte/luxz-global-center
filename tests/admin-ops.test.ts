import { describe, expect, it, vi } from 'vitest';
import {
  handleAdminRequest,
  type AdminDeps,
  type AdminEnv
} from '../src/server/admin-service.ts';
import { fetchAdminDashboard, submitAdminAction } from '../public/admin-client.ts';

const DEPOSIT_ID = '11111111-1111-1111-1111-111111111111';
const ORDER_ID = '22222222-2222-2222-2222-222222222222';

const validEnv: AdminEnv = {
  supabase: {
    url: 'https://example.supabase.co',
    publishableKey: 'pub-key',
    serviceRoleKey: 'srv-key'
  },
  originEnv: { URL: 'https://luxz.netlify.app' }
};

function makeDeps(overrides?: Partial<AdminDeps>): AdminDeps {
  return {
    verifyUserToken: vi.fn().mockResolvedValue({ id: 'admin-1', email: 'admin@example.com' }),
    getRole: vi.fn().mockResolvedValue('owner'),
    getMetrics: vi.fn().mockResolvedValue({
      sales: {
        totalOrders: 1,
        pendingOrders: 0,
        verifiedOrders: 1,
        processingOrders: 0,
        completedOrders: 0,
        refundedOrders: 0,
        canceledOrders: 0,
        verifiedSalesUsdt: 0.74,
        completedSalesUsdt: 0,
        refundedUsdt: 0
      },
      deposits: {
        totalDeposits: 1,
        pendingCount: 1,
        pendingUsdt: 5,
        approvedCount: 0,
        approvedUsdt: 0,
        rejectedCount: 0
      },
      users: {
        total: 1,
        positiveBalanceCount: 1,
        totalBalanceUsdt: 5,
        rows: []
      }
    }),
    listDeposits: vi.fn().mockResolvedValue([
      {
        id: DEPOSIT_ID,
        user_id: 'u1',
        country: 'AR',
        method: 'Mercado Pago',
        amount_usdt: '5.00',
        status: 'pendiente',
        deposit_code: 'LXZ-1234567890',
        payment_reference: null,
        created_at: '2026-12-21T10:00:00Z'
      }
    ]),
    listOrders: vi.fn().mockResolvedValue([
      {
        id: ORDER_ID,
        user_id: 'u1',
        game_name: 'Free Fire',
        product_name: '110 + bono',
        status: 'pago_verificado',
        total_usdt: '0.74',
        sku: 'C1-1VV8KDEM',
        player_data: { ffUid: '999' },
        created_at: '2026-12-21T11:00:00Z'
      }
    ]),
    reviewDeposit: vi.fn().mockResolvedValue({
      deposit_id: DEPOSIT_ID,
      status: 'aprobado',
      amount_usdt: '5.00',
      already_processed: false
    }),
    updateOrder: vi.fn().mockResolvedValue({
      order_id: ORDER_ID,
      status: 'reembolsado',
      refunded_usdt: '0.74',
      already_processed: false
    }),
    ...overrides
  };
}

describe('admin operations service and client', () => {
  it('blocks non-GET/POST, cross-origin, unauthenticated, and non-admin requests', async () => {
    const deps = makeDeps();
    expect(
      (await handleAdminRequest({ httpMethod: 'DELETE', headers: {} }, validEnv, deps)).statusCode
    ).toBe(405);
    expect(
      (
        await handleAdminRequest(
          {
            httpMethod: 'GET',
            headers: {
              origin: 'https://evil.example',
              host: 'luxz.netlify.app',
              'x-forwarded-proto': 'https'
            }
          },
          validEnv,
          deps
        )
      ).statusCode
    ).toBe(403);
    expect(
      (await handleAdminRequest({ httpMethod: 'GET', headers: {} }, validEnv, deps)).statusCode
    ).toBe(401);

    const nonAdminDeps = makeDeps({ getRole: vi.fn().mockResolvedValue(null) });
    const res = await handleAdminRequest(
      { httpMethod: 'GET', headers: { authorization: 'Bearer tok' } },
      validEnv,
      nonAdminDeps
    );
    expect(res.statusCode).toBe(403);
    expect(nonAdminDeps.listDeposits).not.toHaveBeenCalled();
    expect(nonAdminDeps.listOrders).not.toHaveBeenCalled();
  });

  it('returns dashboard data for verified admins', async () => {
    const deps = makeDeps();
    const res = await handleAdminRequest(
      { httpMethod: 'GET', headers: { authorization: 'Bearer tok' } },
      validEnv,
      deps
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.role).toBe('owner');
    expect(body.metrics.sales.verifiedSalesUsdt).toBe(0.74);
    expect(body.metrics.users.totalBalanceUsdt).toBe(5);
    expect(body.deposits).toHaveLength(1);
    expect(body.orders).toHaveLength(1);
    expect(res.body).not.toContain('srv-key');
  });

  it('validates and executes review_deposit and atomic refund update_order actions', async () => {
    const deps = makeDeps();
    expect(
      (
        await handleAdminRequest(
          {
            httpMethod: 'POST',
            headers: { authorization: 'Bearer tok' },
            body: JSON.stringify({
              action: 'review_deposit',
              depositId: 'bad-id',
              decision: 'aprobado'
            })
          },
          validEnv,
          deps
        )
      ).statusCode
    ).toBe(400);

    const approveRes = await handleAdminRequest(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({
          action: 'review_deposit',
          depositId: DEPOSIT_ID,
          decision: 'aprobado',
          reference: 'MP-999'
        })
      },
      validEnv,
      deps
    );
    expect(approveRes.statusCode).toBe(200);
    expect(deps.reviewDeposit).toHaveBeenCalledWith(validEnv.supabase, {
      actorUserId: 'admin-1',
      depositId: DEPOSIT_ID,
      decision: 'aprobado',
      reference: 'MP-999'
    });

    const refundRes = await handleAdminRequest(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({
          action: 'update_order',
          orderId: ORDER_ID,
          status: 'reembolsado'
        })
      },
      validEnv,
      deps
    );
    expect(refundRes.statusCode).toBe(200);
    expect(JSON.parse(refundRes.body).refundedUsdt).toBe(0.74);
  });

  it('maps admin client responses safely including HTML fallback', async () => {
    const dash = await fetchAdminDashboard(
      'tok',
      vi.fn().mockResolvedValue(
        Response.json({ role: 'owner', metrics: null, deposits: [], orders: [] }, { status: 200 })
      )
    );
    expect(dash).toEqual({ ok: true, role: 'owner', metrics: null, deposits: [], orders: [] });

    const html = await submitAdminAction(
      'tok',
      { action: 'update_order', orderId: ORDER_ID, status: 'completado' },
      vi.fn().mockResolvedValue(
        new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
      )
    );
    expect(html.ok).toBe(false);
    expect(html.message).toContain('Netlify Dev');
  });
});
