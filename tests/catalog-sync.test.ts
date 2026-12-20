import { describe, expect, it } from 'vitest';
import {
  applyLiveCatalog,
  formatArsFromUsdt,
  isValidLiveCatalogPayload,
  makeItemKey,
  syncCartItemPrices,
  type StoreGame
} from '../public/catalog-sync.ts';

const baseGames: StoreGame[] = [
  {
    id: 'ff',
    name: 'Free Fire',
    logo: '/images/logos/free-fire.svg',
    subtitle: 'Test',
    items: [
      ['110 + bono', '0.74', '1.290', 'Diamantes'],
      ['Pase Booyah', null, null, 'Pases · Próximamente']
    ]
  },
  {
    id: 'blood',
    name: 'Blood Strike',
    logo: '/images/logos/blood-strike.svg',
    subtitle: 'Test',
    items: [['3.360 Golds', '21.85', '38.020']]
  }
];

describe('live catalog synchronization', () => {
  it('validates live catalog payload shapes defensively', () => {
    expect(isValidLiveCatalogPayload(null)).toBe(false);
    expect(isValidLiveCatalogPayload({})).toBe(false);
    expect(isValidLiveCatalogPayload({ items: 'bad' })).toBe(false);
    expect(
      isValidLiveCatalogPayload({
        items: [{ gameId: 'ff', name: '110 + bono', priceUsdt: 0.74, inStock: true }]
      })
    ).toBe(true);
    expect(
      isValidLiveCatalogPayload({
        items: [{ gameId: 'ff', name: '110 + bono', priceUsdt: '0.74', inStock: true }]
      })
    ).toBe(false);
  });

  it('formats ARS rounded to nearest 10 with thousands dot', () => {
    expect(formatArsFromUsdt(0.74, 1740)).toBe('1.290');
    expect(formatArsFromUsdt(21.85, 1740)).toBe('38.020');
  });

  it('applies live prices immutably and tracks out-of-stock items', () => {
    const result = applyLiveCatalog(baseGames, {
      updatedAt: '2026-12-20T18:00:00Z',
      items: [
        { sku: 'C1-FF-110', gameId: 'ff', name: '110 + bono', priceUsdt: 0.8, inStock: true },
        { sku: 'C1-BS-3360', gameId: 'blood', name: '3.360 Golds', priceUsdt: 22.1, inStock: false }
      ]
    });

    // Source games stay immutable
    expect(baseGames[0].items[0][1]).toBe('0.74');
    expect(baseGames[1].items[0][1]).toBe('21.85');

    // Updated prices applied
    expect(result.games[0].items[0]).toEqual(['110 + bono', '0.80', '1.390', 'Diamantes']);
    // Unmapped upcoming item preserved
    expect(result.games[0].items[1]).toEqual(['Pase Booyah', null, null, 'Pases · Próximamente']);
    // Out-of-stock keeps price visible and marks key
    expect(result.games[1].items[0]).toEqual(['3.360 Golds', '22.10', '38.450']);
    expect(result.outOfStockKeys.has(makeItemKey('blood', '3.360 Golds'))).toBe(true);
    expect(result.outOfStockKeys.has(makeItemKey('ff', '110 + bono'))).toBe(false);
    expect(result.skuByKey.get(makeItemKey('ff', '110 + bono'))).toBe('C1-FF-110');
    expect(result.skuByKey.get(makeItemKey('blood', '3.360 Golds'))).toBe('C1-BS-3360');
    expect(result.updatedCount).toBe(2);
    expect(result.outOfStockCount).toBe(1);
    expect(result.updatedAt).toBe('2026-12-20T18:00:00Z');
  });

  it('ignores invalid live prices and clears out-of-stock state when restocked', () => {
    const restocked = applyLiveCatalog(baseGames, {
      items: [
        { gameId: 'ff', name: '110 + bono', priceUsdt: -1, inStock: true },
        { gameId: 'blood', name: '3.360 Golds', priceUsdt: 21.85, inStock: true }
      ]
    });

    expect(restocked.games[0].items[0][1]).toBe('0.74');
    expect(restocked.outOfStockKeys.size).toBe(0);
    expect(restocked.updatedCount).toBe(1);
  });

  it('updates matching cart item prices without mutating unrelated entries', () => {
    const synced = applyLiveCatalog(baseGames, {
      items: [{ gameId: 'ff', name: '110 + bono', priceUsdt: 0.85, inStock: true }]
    });
    const cart = [
      { game: 'Free Fire', item: baseGames[0].items[0], usd: '0.74', ars: '1.290' },
      { game: 'Blood Strike', item: baseGames[1].items[0], usd: '21.85', ars: '38.020' }
    ];

    const updatedCart = syncCartItemPrices(cart, synced.games);
    expect(updatedCart[0].usd).toBe('0.85');
    expect(updatedCart[0].ars).toBe('1.480');
    expect(updatedCart[1]).toEqual(cart[1]);
  });
});
