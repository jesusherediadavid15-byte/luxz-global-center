import { describe, expect, it, vi } from 'vitest';
import { validatePlayerDataForGame } from '../src/server/player-validation.ts';
import {
  handleCreatePayment,
  type CreatePaymentDeps,
  type CreatePaymentEnv
} from '../src/server/create-payment-service.ts';
import { submitWalletPurchase } from '../public/wallet-purchase.ts';

const IDEMPOTENCY_KEY = 'lgc_12345678-1234-1234-1234-1234567890ab';

const validEnv: CreatePaymentEnv = {
  centralOneApiKey: 'c1-key',
  marginPercent: 3.0,
  supabase: {
    url: 'https://example.supabase.co',
    publishableKey: 'pub-key',
    serviceRoleKey: 'srv-key'
  }
};

const rawCatalogPayload = {
  items: [
    {
      sku: 'C1-1VV8KDEM',
      region: 'LATAM',
      status: 'active',
      in_stock: true,
      reseller_price: '0.7113',
      requires_target: true,
      target_fields: ['player_id']
    },
    {
      sku: 'C1-G0VRN1HH',
      region: 'GLOBAL',
      status: 'active',
      in_stock: true,
      reseller_price: '0.8561',
      requires_target: true,
      target_fields: ['player_id', 'additional_information']
    },
    {
      sku: 'C1-JEFHMHV8',
      region: 'GLOBAL',
      status: 'active',
      in_stock: false,
      reseller_price: '0.9003',
      requires_target: true,
      target_fields: ['player_id']
    }
  ]
};

function makeDeps(overrides?: Partial<CreatePaymentDeps>): CreatePaymentDeps {
  return {
    verifyUserToken: vi.fn().mockResolvedValue({ id: 'user-1', email: 'u@example.com' }),
    fetchCatalog: vi.fn().mockResolvedValue(rawCatalogPayload),
    executePurchase: vi.fn().mockResolvedValue({
      purchase_id: 'pur-1',
      total_usdt: '0.74',
      item_count: 1,
      balance_after: '4.26',
      already_processed: false
    }),
    ...overrides
  };
}

describe('player data server validation', () => {
  it('validates all required fields across supported games', () => {
    expect(validatePlayerDataForGame('ff', 'Diamantes', { ffUid: ' 12345 ' })).toEqual({
      ok: true,
      data: { ffUid: '12345' }
    });
    expect(validatePlayerDataForGame('ml', null, { playerId: '1', zoneId: '2' })).toEqual({
      ok: true,
      data: { playerId: '1', zoneId: '2' }
    });
    expect(validatePlayerDataForGame('ml', null, { playerId: '1' }).ok).toBe(false);
    expect(validatePlayerDataForGame('delta', null, {}).ok).toBe(false);
    expect(
      validatePlayerDataForGame('roblox', '+18', {
        robloxAge: 'U18',
        robloxUsername: 'alex',
        roblox2fa: 'confirmed'
      }).ok
    ).toBe(false);
    expect(
      validatePlayerDataForGame('roblox', '+18', {
        robloxAge: '+18',
        robloxUsername: 'alex',
        roblox2fa: 'confirmed'
      })
    ).toEqual({
      ok: true,
      data: { robloxAge: '+18', robloxUsername: 'alex', roblox2fa: 'confirmed' }
    });
  });
});

describe('create-payment wallet purchase service', () => {
  it('rejects non-POST, unconfigured env, missing token, and bad payloads', async () => {
    const deps = makeDeps();
    expect(
      (await handleCreatePayment({ httpMethod: 'GET', headers: {} }, validEnv, deps)).statusCode
    ).toBe(405);
    expect(
      (
        await handleCreatePayment(
          { httpMethod: 'POST', headers: {} },
          { centralOneApiKey: null, marginPercent: 3.0, supabase: null },
          deps
        )
      ).statusCode
    ).toBe(503);
    expect(
      (
        await handleCreatePayment(
          {
            httpMethod: 'POST',
            headers: {},
            body: JSON.stringify({
              idempotencyKey: IDEMPOTENCY_KEY,
              items: [{ sku: 'C1-1VV8KDEM', playerData: { ffUid: '123' } }]
            })
          },
          validEnv,
          deps
        )
      ).statusCode
    ).toBe(401);
    expect(
      (
        await handleCreatePayment(
          {
            httpMethod: 'POST',
            headers: { authorization: 'Bearer tok' },
            body: JSON.stringify({ idempotencyKey: 'short', items: [] })
          },
          validEnv,
          deps
        )
      ).statusCode
    ).toBe(400);
  });

  it('ignores spoofed browser prices and charges authoritative server price', async () => {
    const deps = makeDeps();
    const res = await handleCreatePayment(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({
          idempotencyKey: IDEMPOTENCY_KEY,
          userId: 'attacker-id',
          totalUsdt: 0.01,
          items: [
            {
              sku: 'C1-1VV8KDEM',
              priceUsdt: 0.01,
              playerData: { ffUid: '999888' }
            }
          ]
        })
      },
      validEnv,
      deps
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('srv-key');
    expect(res.body).not.toContain('c1-key');
    expect(deps.executePurchase).toHaveBeenCalledWith(validEnv.supabase, {
      userId: 'user-1',
      idempotencyKey: IDEMPOTENCY_KEY,
      items: [
        {
          sku: 'C1-1VV8KDEM',
          game_name: 'Free Fire',
          product_name: '110',
          price_usdt: 0.74,
          player_data: { ffUid: '999888' },
          bonus_gems: 0
        }
      ]
    });
  });

  it('rejects out-of-stock SKUs and insufficient balance with 409', async () => {
    const deps = makeDeps();
    const oosRes = await handleCreatePayment(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({
          idempotencyKey: IDEMPOTENCY_KEY,
          items: [{ sku: 'C1-JEFHMHV8', playerData: { pubgUid: '111' } }]
        })
      },
      validEnv,
      deps
    );
    expect(oosRes.statusCode).toBe(409);
    expect(deps.executePurchase).not.toHaveBeenCalled();

    const { SupabaseAdminError } = await import('../src/server/supabase-admin-service.ts');
    const lowBalanceDeps = makeDeps({
      executePurchase: vi.fn().mockRejectedValue(new SupabaseAdminError('Saldo insuficiente.', 409))
    });
    const lowRes = await handleCreatePayment(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({
          idempotencyKey: IDEMPOTENCY_KEY,
          items: [{ sku: 'C1-1VV8KDEM', playerData: { ffUid: '123' } }]
        })
      },
      validEnv,
      lowBalanceDeps
    );
    expect(lowRes.statusCode).toBe(409);
    expect(JSON.parse(lowRes.body).error).toContain('Saldo insuficiente');
  });

  it('maps wallet purchase client outcomes cleanly', async () => {
    const ok = await submitWalletPurchase(
      'tok',
      { idempotencyKey: IDEMPOTENCY_KEY, items: [{ sku: 'C1-1VV8KDEM', playerData: { ffUid: '1' } }] },
      vi.fn().mockResolvedValue(
        Response.json(
          { status: 'pago_verificado', totalUsdt: 0.74, balanceAfter: 4.26, message: 'OK' },
          { status: 200 }
        )
      )
    );
    expect(ok).toEqual({
      ok: true,
      requiresAuth: false,
      message: 'OK',
      totalUsdt: 0.74,
      balanceAfter: 4.26
    });

    const html = await submitWalletPurchase(
      'tok',
      { idempotencyKey: IDEMPOTENCY_KEY, items: [{ sku: 'C1-1VV8KDEM', playerData: { ffUid: '1' } }] },
      vi.fn().mockResolvedValue(new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }))
    );
    expect(html.ok).toBe(false);
    expect(html.message).toContain('Worker de Cloudflare');
  });
});
