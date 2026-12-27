import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  calculateRedeemGemsCost,
  normalizeBonusGems,
  normalizeGemsPerUsdt,
  normalizeRedeemOverride
} from '../src/server/gems-types.ts';
import {
  clearGemsCache,
  handleAdminGemsRequest,
  handleRedeemGemsRequest,
  type AdminGemsDeps,
  type GemsEnv,
  type RedeemGemsDeps
} from '../src/server/gems-service.ts';
import { transformCentralOneCatalog } from '../src/server/centralone-catalog-service.ts';
import { clearMemoryRateLimits } from '../src/server/rate-limiter.ts';
import { formatBonusGemsLabel, stripLegacyBonoSuffix } from '../public/gems-client.ts';
import { applyLiveCatalog, makeItemKey, type StoreGame } from '../public/catalog-sync.ts';
import { SupabaseAdminError } from '../src/server/supabase-http.ts';

const configuredEnv: GemsEnv = {
  supabase: {
    url: 'https://example.supabase.co',
    publishableKey: 'pub-key',
    serviceRoleKey: 'srv-key'
  },
  centralOneApiKey: 'c1-key',
  marginPercent: 3,
  originEnv: { URL: 'https://luxz.example' }
};

const authHeaders = {
  host: 'luxz.example',
  origin: 'https://luxz.example',
  authorization: 'Bearer tok'
};

function makeAdminDeps(overrides: Partial<AdminGemsDeps> = {}): AdminGemsDeps {
  return {
    verifyUserToken: vi.fn(async () => ({ id: 'admin-1', email: 'admin@luxz.example' })),
    getRole: vi.fn(async () => 'admin' as const),
    fetchSnapshot: vi.fn(async () => ({
      settings: { gemsPerUsdt: 100, updatedAt: null },
      rules: []
    })),
    loadDynamicCatalog: vi.fn(async () => ({ games: [], items: [] })),
    saveSettings: vi.fn(async (_cfg, input) => ({
      gemsPerUsdt: input.gemsPerUsdt,
      updatedAt: '2026-12-27T12:00:00.000Z'
    })),
    saveRule: vi.fn(async (_cfg, input) => ({
      sku: input.sku,
      bonusGems: input.bonusGems,
      redeemEnabled: input.redeemEnabled,
      redeemGemsOverride: input.redeemGemsOverride,
      updatedAt: '2026-12-27T12:00:00.000Z'
    })),
    deleteRule: vi.fn(async () => undefined),
    recordAudit: vi.fn(async () => undefined),
    invalidateCaches: vi.fn(async () => undefined),
    ...overrides
  };
}

function makeRedeemDeps(overrides: Partial<RedeemGemsDeps> = {}): RedeemGemsDeps {
  return {
    verifyUserToken: vi.fn(async () => ({ id: 'buyer-1', email: 'buyer@luxz.example' })),
    loadDynamicCatalog: vi.fn(async () => ({ games: [], items: [] })),
    fetchGems: vi.fn(async () => ({
      settings: { gemsPerUsdt: 100, updatedAt: null },
      rules: [
        {
          sku: 'C1-1VV8KDEM',
          bonusGems: 15,
          redeemEnabled: true,
          redeemGemsOverride: null,
          updatedAt: null
        },
        {
          sku: 'C1-XRYZEHKP',
          bonusGems: 0,
          redeemEnabled: false,
          redeemGemsOverride: null,
          updatedAt: null
        }
      ]
    })),
    fetchCatalog: vi.fn(async () => ({
      items: [
        {
          sku: 'C1-1VV8KDEM',
          status: 'active',
          in_stock: true,
          reseller_price: 1.0,
          currency: 'USDT'
        },
        {
          sku: 'C1-XRYZEHKP',
          status: 'active',
          in_stock: true,
          reseller_price: 2.0,
          currency: 'USDT'
        },
        {
          sku: 'C1-VV2BJ3S8',
          status: 'active',
          in_stock: false,
          reseller_price: 3.0,
          currency: 'USDT'
        }
      ]
    })),
    executeRedemption: vi.fn(async () => ({
      order_ids: ['ord-1'],
      total_gems: 103,
      item_count: 1,
      balance_after: 97,
      already_processed: false
    })),
    ...overrides
  };
}

describe('Luxz Gemas formatting and hybrid pricing helpers', () => {
  it('strips legacy + bono suffix and formats bonus labels dynamically', () => {
    expect(stripLegacyBonoSuffix('110 + bono')).toBe('110');
    expect(stripLegacyBonoSuffix('341 + BONO')).toBe('341');
    expect(stripLegacyBonoSuffix('110')).toBe('110');

    expect(formatBonusGemsLabel(0)).toBe('');
    expect(formatBonusGemsLabel(null)).toBe('');
    expect(formatBonusGemsLabel(1)).toBe('+ 1 Luxz Gema');
    expect(formatBonusGemsLabel(25)).toBe('+ 25 Luxz Gemas');
  });

  it('validates gem numeric inputs and calculates hybrid redemption cost', () => {
    expect(normalizeGemsPerUsdt(0)).toBe(0);
    expect(normalizeGemsPerUsdt(100)).toBe(100);
    expect(normalizeGemsPerUsdt(1.5)).toBeNull();
    expect(normalizeBonusGems(-1)).toBeNull();
    expect(normalizeBonusGems(50)).toBe(50);
    expect(normalizeRedeemOverride('')).toBeNull();
    expect(normalizeRedeemOverride(0)).toBeUndefined();
    expect(normalizeRedeemOverride(250)).toBe(250);

    // Global rate
    expect(calculateRedeemGemsCost({ priceUsdt: 1.03, gemsPerUsdt: 100 })).toBe(103);
    // Disabled SKU override
    expect(
      calculateRedeemGemsCost({
        priceUsdt: 1.03,
        gemsPerUsdt: 100,
        rule: { sku: 'C1-1', bonusGems: 0, redeemEnabled: false, redeemGemsOverride: 50, updatedAt: null }
      })
    ).toBeNull();
    // Manual SKU override replaces global rate
    expect(
      calculateRedeemGemsCost({
        priceUsdt: 1.03,
        gemsPerUsdt: 100,
        rule: { sku: 'C1-1', bonusGems: 10, redeemEnabled: true, redeemGemsOverride: 80, updatedAt: null }
      })
    ).toBe(80);
    // Global disabled without override
    expect(calculateRedeemGemsCost({ priceUsdt: 1.03, gemsPerUsdt: 0 })).toBeNull();
  });

  it('attaches bonusGems and redeemGemsCost in catalog transform only when gemsSnapshot is passed', () => {
    const transformed = transformCentralOneCatalog(
      {
        items: [
          { sku: 'C1-1VV8KDEM', status: 'active', in_stock: true, reseller_price: '1.00' }
        ]
      },
      {
        marginPercent: 3,
        gemsSnapshot: {
          settings: { gemsPerUsdt: 100, updatedAt: null },
          rules: [
            {
              sku: 'C1-1VV8KDEM',
              bonusGems: 20,
              redeemEnabled: true,
              redeemGemsOverride: null,
              updatedAt: null
            }
          ]
        }
      }
    );
    const ff110 = transformed.items.find((i) => i.sku === 'C1-1VV8KDEM');
    expect(ff110?.name).toBe('110');
    expect(ff110?.bonusGems).toBe(20);
    expect(ff110?.redeemGemsCost).toBe(103);
  });

  it('tracks bonusGemsByKey and redeemGemsByKey in applyLiveCatalog', () => {
    const base: StoreGame[] = [
      {
        id: 'ff',
        name: 'Free Fire',
        logo: '/images/logos/free-fire.png',
        subtitle: 'Test',
        items: [['110', '0.74', '1.290', 'Diamantes']]
      }
    ];
    const applied = applyLiveCatalog(base, {
      items: [
        {
          sku: 'C1-1VV8KDEM',
          gameId: 'ff',
          name: '110',
          priceUsdt: 1.03,
          inStock: true,
          bonusGems: 12,
          redeemGemsCost: 103
        }
      ]
    });
    expect(applied.bonusGemsByKey.get(makeItemKey('ff', '110'))).toBe(12);
    expect(applied.redeemGemsByKey.get(makeItemKey('ff', '110'))).toBe(103);
  });
});

describe('Admin Luxz Gemas service', () => {
  beforeEach(() => {
    clearGemsCache();
    clearMemoryRateLimits();
  });

  it('enforces admin/owner role and rate limiting', async () => {
    const denied = await handleAdminGemsRequest(
      { httpMethod: 'GET', headers: authHeaders },
      configuredEnv,
      makeAdminDeps({ getRole: vi.fn(async () => null) })
    );
    expect(denied.statusCode).toBe(403);

    const limited = await handleAdminGemsRequest(
      {
        httpMethod: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ action: 'save_global_rate', gemsPerUsdt: 100 })
      },
      configuredEnv,
      makeAdminDeps({
        rateLimit: vi.fn(async () => ({
          allowed: false,
          remaining: 0,
          retryAfterSeconds: 30,
          backend: 'memory' as const
        }))
      })
    );
    expect(limited.statusCode).toBe(429);
  });

  it('saves global rate, SKU rules, deletes rules, logs audit, and invalidates caches', async () => {
    const deps = makeAdminDeps({ getRole: vi.fn(async () => 'owner' as const) });

    const rateRes = await handleAdminGemsRequest(
      {
        httpMethod: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ action: 'save_global_rate', gemsPerUsdt: 120 })
      },
      configuredEnv,
      deps
    );
    expect(rateRes.statusCode).toBe(200);
    expect(deps.saveSettings).toHaveBeenCalledTimes(1);
    expect(deps.recordAudit).toHaveBeenCalledTimes(1);
    expect(deps.invalidateCaches).toHaveBeenCalledTimes(1);

    const ruleRes = await handleAdminGemsRequest(
      {
        httpMethod: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          action: 'save_sku_rule',
          sku: 'C1-1VV8KDEM',
          bonusGems: 15,
          redeemEnabled: true,
          redeemGemsOverride: 95
        })
      },
      configuredEnv,
      deps
    );
    expect(ruleRes.statusCode).toBe(200);
    expect(deps.saveRule).toHaveBeenCalledWith(
      configuredEnv.supabase,
      expect.objectContaining({
        sku: 'C1-1VV8KDEM',
        bonusGems: 15,
        redeemEnabled: true,
        redeemGemsOverride: 95
      })
    );

    const delRes = await handleAdminGemsRequest(
      {
        httpMethod: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ action: 'delete_sku_rule', sku: 'C1-1VV8KDEM' })
      },
      configuredEnv,
      deps
    );
    expect(delRes.statusCode).toBe(200);
    expect(deps.deleteRule).toHaveBeenCalledWith(configuredEnv.supabase, 'C1-1VV8KDEM');
  });
});

describe('Redeem with Luxz Gemas service', () => {
  beforeEach(() => {
    clearGemsCache();
    clearMemoryRateLimits();
  });

  it('redeems using server-authoritative gem cost and validates player data', async () => {
    const deps = makeRedeemDeps();
    const res = await handleRedeemGemsRequest(
      {
        httpMethod: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          idempotencyKey: 'lgc_gem_redeem_123456',
          items: [{ sku: 'C1-1VV8KDEM', gemsCost: 1, playerData: { ffUid: '99887766' } }]
        })
      },
      configuredEnv,
      deps
    );
    expect(res.statusCode).toBe(200);
    expect(deps.executeRedemption).toHaveBeenCalledWith(
      configuredEnv.supabase,
      expect.objectContaining({
        userId: 'buyer-1',
        items: [expect.objectContaining({ sku: 'C1-1VV8KDEM', gems_cost: 103 })]
      })
    );
  });

  it('rejects disabled SKUs (400), out-of-stock SKUs (409), and insufficient gems (409)', async () => {
    const deps = makeRedeemDeps();

    const disabled = await handleRedeemGemsRequest(
      {
        httpMethod: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          idempotencyKey: 'lgc_gem_redeem_disabled1',
          items: [{ sku: 'C1-XRYZEHKP', playerData: { ffUid: '12345' } }]
        })
      },
      configuredEnv,
      deps
    );
    expect(disabled.statusCode).toBe(400);

    const oos = await handleRedeemGemsRequest(
      {
        httpMethod: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          idempotencyKey: 'lgc_gem_redeem_oos_1234',
          items: [{ sku: 'C1-VV2BJ3S8', playerData: { ffUid: '12345' } }]
        })
      },
      configuredEnv,
      deps
    );
    expect(oos.statusCode).toBe(409);

    const insufficient = await handleRedeemGemsRequest(
      {
        httpMethod: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          idempotencyKey: 'lgc_gem_redeem_low_1234',
          items: [{ sku: 'C1-1VV8KDEM', playerData: { ffUid: '12345' } }]
        })
      },
      configuredEnv,
      makeRedeemDeps({
        executeRedemption: vi.fn(async () => {
          throw new SupabaseAdminError('Saldo de Luxz Gemas insuficiente.', 409);
        })
      })
    );
    expect(insufficient.statusCode).toBe(409);
  });
});
