import { describe, expect, it, vi } from 'vitest';
import {
  handleAdminCatalogRequest,
  isSafeLogoUrl,
  normalizeGameSlug,
  type AdminCatalogDeps,
  type AdminCatalogEnv
} from '../src/server/admin-catalog-service.ts';
import { mergeStoreMappings, CENTRALONE_STORE_MAP } from '../src/server/centralone-store-map.ts';
import { validatePlayerDataForGame } from '../src/server/player-validation.ts';
import { applyLiveCatalog, type StoreGame } from '../public/catalog-sync.ts';

function createEnv(): AdminCatalogEnv {
  return {
    supabase: {
      url: 'https://demo.supabase.co',
      publishableKey: 'pk_test',
      serviceRoleKey: 'sk_test'
    },
    centralOneApiKey: 'c1_live_test',
    marginPercent: 3.0,
    originEnv: { URL: 'https://luxz.example.com' }
  };
}

function createDeps(role: 'owner' | 'admin' | null = 'owner'): AdminCatalogDeps {
  return {
    verifyUserToken: vi.fn(async () => ({ id: 'user-owner-1', email: 'owner@example.com' })),
    getRole: vi.fn(async () => role),
    listCatalog: vi.fn(async () => ({ games: [], items: [] })),
    saveGame: vi.fn(async (_cfg, input) => ({
      id: input.id,
      name: input.name,
      logo: input.logo,
      subtitle: input.subtitle,
      player_field_label: input.playerFieldLabel,
      is_active: true,
      sort_order: 100
    })),
    toggleGame: vi.fn(async (_cfg, gameId, isActive) => ({
      id: gameId,
      name: 'Genshin Impact',
      logo: '/images/genshin.png',
      subtitle: 'Cristales',
      player_field_label: 'UID',
      is_active: isActive,
      sort_order: 100
    })),
    addItem: vi.fn(async (_cfg, input) => ({
      id: '11111111-1111-4111-8111-111111111111',
      game_id: input.gameId,
      sku: input.sku,
      name: input.name,
      item_group: input.itemGroup,
      is_active: true,
      sort_order: 100
    })),
    deleteItem: vi.fn(async () => {}),
    recordAudit: vi.fn(async () => {}),
    fetchRawCentralOne: vi.fn(async () => ({
      items: [
        {
          sku: 'C1-GENSHIN300',
          name: 'Genshin Impact 300 Genesis Crystals',
          product_family_name: 'Genshin Impact',
          region: 'GLOBAL',
          status: 'active',
          in_stock: true,
          reseller_price: 4.0
        },
        {
          sku: 'C1-INACTIVE',
          name: 'Genshin Disabled',
          status: 'inactive',
          in_stock: true,
          reseller_price: 2.0
        }
      ]
    })),
    invalidateCache: vi.fn(async () => {}),
    rateLimit: vi.fn(async () => ({ allowed: true, remaining: 29, retryAfterSeconds: 0 }))
  };
}

describe('admin-catalog-service', () => {
  it('blocks non-owner admin role with 403', async () => {
    const res = await handleAdminCatalogRequest(
      { httpMethod: 'GET', headers: { authorization: 'Bearer tok' } },
      createEnv(),
      createDeps('admin')
    );
    expect(res.statusCode).toBe(403);
  });

  it('searches Central One active items for owner without exposing reseller_price', async () => {
    const res = await handleAdminCatalogRequest(
      {
        httpMethod: 'GET',
        headers: { authorization: 'Bearer tok' },
        queryStringParameters: { q: 'genshin' }
      },
      createEnv(),
      createDeps('owner')
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { matches: Array<Record<string, unknown>> };
    expect(body.matches).toHaveLength(1);
    expect(body.matches[0]?.sku).toBe('C1-GENSHIN300');
    expect(body.matches[0]?.priceUsdt).toBe(4.12);
    expect('reseller_price' in (body.matches[0] ?? {})).toBe(false);
  });

  it('validates and saves a dynamic game, logs audit, and invalidates cache', async () => {
    const deps = createDeps('owner');
    const badLogo = await handleAdminCatalogRequest(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({
          action: 'save_game',
          name: 'Genshin Impact',
          logo: 'javascript:alert(1)'
        })
      },
      createEnv(),
      deps
    );
    expect(badLogo.statusCode).toBe(400);

    const ok = await handleAdminCatalogRequest(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({
          action: 'save_game',
          name: 'Genshin Impact',
          logo: 'https://cdn.example.com/genshin.png',
          playerFieldLabel: 'UID de Genshin'
        })
      },
      createEnv(),
      deps
    );
    expect(ok.statusCode).toBe(200);
    expect(deps.saveGame).toHaveBeenCalledTimes(1);
    expect(deps.recordAudit).toHaveBeenCalledTimes(1);
    expect(deps.invalidateCache).toHaveBeenCalledTimes(1);
  });

  it('adds and deletes a SKU item and validates slug/logo helpers', async () => {
    expect(normalizeGameSlug('  Genshin Impact! ')).toBe('genshin-impact');
    expect(isSafeLogoUrl('/images/genshin.png')).toBe(true);
    expect(isSafeLogoUrl('https://cdn.example.com/logo.png')).toBe(true);
    expect(isSafeLogoUrl('http://insecure.example.com/logo.png')).toBe(false);

    const deps = createDeps('owner');
    const addRes = await handleAdminCatalogRequest(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({
          action: 'add_item',
          gameId: 'genshin-impact',
          sku: 'C1-GENSHIN300',
          name: '300 Cristales'
        })
      },
      createEnv(),
      deps
    );
    expect(addRes.statusCode).toBe(200);

    const delRes = await handleAdminCatalogRequest(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({
          action: 'delete_item',
          itemId: '11111111-1111-4111-8111-111111111111'
        })
      },
      createEnv(),
      deps
    );
    expect(delRes.statusCode).toBe(200);
  });
});

describe('dynamic catalog merge, frontend sync, and player validation', () => {
  it('merges active dynamic games/items into store map and hydrates frontend catalog', () => {
    const merged = mergeStoreMappings(
      CENTRALONE_STORE_MAP,
      [{ id: 'genshin', name: 'Genshin Impact', is_active: true }],
      [
        {
          game_id: 'genshin',
          sku: 'C1-GENSHIN300',
          name: '300 Cristales',
          item_group: 'Cristales',
          is_active: true
        }
      ]
    );
    expect(merged.some((entry) => entry.sku === 'C1-GENSHIN300')).toBe(true);

    const baseGames: StoreGame[] = [];
    const applied = applyLiveCatalog(baseGames, {
      dynamicGames: [
        {
          id: 'genshin',
          name: 'Genshin Impact',
          logo: 'https://cdn.example.com/genshin.png',
          subtitle: 'Cristales',
          playerFieldLabel: 'UID de Genshin'
        }
      ],
      items: [
        {
          gameId: 'genshin',
          name: '300 Cristales',
          group: 'Cristales',
          sku: 'C1-GENSHIN300',
          priceUsdt: 4.12,
          inStock: true
        }
      ]
    });
    expect(applied.games).toHaveLength(1);
    expect(applied.games[0]?.items[0]?.[1]).toBe('4.12');
    expect(applied.skuByKey.get('genshin|300 Cristales')).toBe('C1-GENSHIN300');

    expect(validatePlayerDataForGame('genshin', null, { playerTarget: '800123456' })).toEqual({
      ok: true,
      data: { playerTarget: '800123456' }
    });
    expect(validatePlayerDataForGame('genshin', null, {}).ok).toBe(false);
  });
});
