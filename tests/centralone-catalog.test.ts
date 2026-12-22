import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MARGIN_PERCENT,
  calculatePublicPriceUsdt,
  extractStoreRawCatalog,
  resolveMarginPercent,
  transformCentralOneCatalog,
  type RawCentralOneItem
} from '../src/server/centralone-catalog-service.ts';
import { CENTRALONE_STORE_MAP, type StoreSkuMapping } from '../src/server/centralone-store-map.ts';

describe('Central One catalog server service', () => {
  it('resolves margin percent safely with a 3.0% default', () => {
    expect(DEFAULT_MARGIN_PERCENT).toBe(3.0);
    expect(resolveMarginPercent(undefined)).toBe(3.0);
    expect(resolveMarginPercent('')).toBe(3.0);
    expect(resolveMarginPercent('5.5')).toBe(5.5);
    expect(resolveMarginPercent('0')).toBe(0);
    expect(resolveMarginPercent('-2')).toBe(3.0);
    expect(resolveMarginPercent('invalid')).toBe(3.0);
    expect(resolveMarginPercent('999')).toBe(3.0);
  });

  it('rounds prices up to 2 decimals without floating-point overshoot', () => {
    expect(calculatePublicPriceUsdt('1.00', 3)).toBe(1.03);
    expect(calculatePublicPriceUsdt('0.7113', 3)).toBe(0.74);
    expect(calculatePublicPriceUsdt('21.2077', 3)).toBe(21.85);
    expect(calculatePublicPriceUsdt(0, 3)).toBeNull();
    expect(calculatePublicPriceUsdt('-1.00', 3)).toBeNull();
    expect(calculatePublicPriceUsdt('abc', 3)).toBeNull();
  });

  it('filters to configured store SKUs and never exposes reseller_price or marginPercent', () => {
    const storeMap: StoreSkuMapping[] = [
      { sku: 'C1-STORE-1', gameId: 'ff', gameName: 'Free Fire', name: '110 + bono', group: 'Diamantes' },
      { sku: 'C1-MISSING', gameId: 'blood', gameName: 'Blood Strike', name: '51 Golds', group: null },
      { sku: 'C1-OOS', gameId: 'pubg', gameName: 'PUBG Mobile', name: '60 UC', group: 'UC' }
    ];
    const rawItems: RawCentralOneItem[] = [
      {
        sku: 'C1-UNRELATED',
        region: 'US',
        status: 'active',
        in_stock: true,
        reseller_price: '99.99'
      },
      {
        sku: 'C1-STORE-1',
        region: 'LATAM',
        status: 'active',
        in_stock: true,
        reseller_price: '0.7113',
        requires_target: true,
        target_fields: ['player_id'],
        price_updated_at: '2026-12-20T01:00:00Z'
      },
      {
        sku: 'C1-OOS',
        region: 'GLOBAL',
        status: 'active',
        in_stock: false,
        reseller_price: '0.9003',
        requires_target: true,
        target_fields: ['player_id']
      }
    ];

    const result = transformCentralOneCatalog(
      { items: rawItems },
      { marginPercent: 3.0, storeMap, now: new Date('2026-12-20T15:00:00Z') }
    );

    expect(result.source).toBe('central-one');
    expect(result.currency).toBe('USDT');
    expect(result.updatedAt).toBe('2026-12-20T15:00:00.000Z');
    expect(result.itemCount).toBe(3);

    const json = JSON.stringify(result);
    expect(json).not.toContain('reseller_price');
    expect(json).not.toContain('marginPercent');
    expect(json).not.toContain('C1-UNRELATED');
    expect(json).not.toContain('0.7113');

    expect(result.items[0]).toEqual({
      sku: 'C1-STORE-1',
      gameId: 'ff',
      gameName: 'Free Fire',
      name: '110 + bono',
      group: 'Diamantes',
      region: 'LATAM',
      currency: 'USDT',
      priceUsdt: 0.74,
      inStock: true,
      requiresTarget: true,
      targetFields: ['player_id'],
      priceUpdatedAt: '2026-12-20T01:00:00Z'
    });
    expect(result.items[1]).toMatchObject({
      sku: 'C1-MISSING',
      priceUsdt: null,
      inStock: false
    });
    expect(result.items[2]).toMatchObject({
      sku: 'C1-OOS',
      priceUsdt: 0.93,
      inStock: false
    });
  });

  it('throws on invalid upstream payload shape', () => {
    expect(() => transformCentralOneCatalog({})).toThrow(
      'Respuesta de catálogo de Central One inválida.'
    );
  });

  it('keeps unique SKUs across the configured store map', () => {
    const skus = CENTRALONE_STORE_MAP.map((entry) => entry.sku);
    expect(new Set(skus).size).toBe(skus.length);
    expect(skus.length).toBe(102);
  });

  it('extracts only configured store SKUs to minimize server cache footprint', () => {
    const subset = extractStoreRawCatalog({
      items: [
        { sku: 'C1-UNRELATED', reseller_price: '1.00' },
        { sku: 'C1-1VV8KDEM', reseller_price: '0.7113' }
      ]
    });

    expect(subset.items).toEqual([{ sku: 'C1-1VV8KDEM', reseller_price: '0.7113' }]);
  });
});
