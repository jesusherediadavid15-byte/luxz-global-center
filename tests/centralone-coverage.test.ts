import { describe, expect, it } from 'vitest';
import { normalizeCoverageResponse } from '../src/server/centralone-coverage-service.ts';

describe('Central One player validation coverage service', () => {
  it('filters coverage strictly to configured store games and normalizes fields', () => {
    const raw = {
      success: true,
      games: [
        { game: 'Free Fire', regions: ['LATAM', 'BR'], requires_server: false },
        { game: 'Mobile Legends', regions: ['GLOBAL'], requires_server: true },
        { game: 'Arena Breakout', regions: ['GLOBAL'], requires_server: false }
      ],
      products: [
        { product_id: '1', name: 'FF 110', region: 'LATAM', game: 'Free Fire' },
        { product_id: '2', name: 'ML 112', region: 'GLOBAL', game: 'Mobile Legends' },
        { product_id: '3', name: 'AB 60', region: 'GLOBAL', game: 'Arena Breakout' }
      ]
    };

    const result = normalizeCoverageResponse(raw, {
      now: new Date('2026-12-20T18:30:00Z')
    });

    expect(result).toEqual({
      source: 'central-one',
      updatedAt: '2026-12-20T18:30:00.000Z',
      games: [
        { game: 'Free Fire', regions: ['LATAM', 'BR'], requiresServer: false },
        { game: 'Mobile Legends', regions: ['GLOBAL'], requiresServer: true }
      ],
      supportedProductCount: 2
    });
  });

  it('throws on invalid coverage payload shape', () => {
    expect(() => normalizeCoverageResponse({ success: false })).toThrow(
      'Respuesta de cobertura de Central One inválida.'
    );
  });

  it('handles missing products array safely', () => {
    const result = normalizeCoverageResponse({
      success: true,
      games: [{ game: 'Blood Strike', regions: ['GLOBAL'], requires_server: false }]
    });

    expect(result.games).toHaveLength(1);
    expect(result.supportedProductCount).toBe(0);
  });
});
