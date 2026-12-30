import { describe, expect, it } from 'vitest';
import { mergeLiveRates } from '../public/live-rates';

describe('live rates state', () => {
  it('keeps the last valid rate for every currency', () => {
    const previous = mergeLiveRates(
      { ARS: null, VES: null, COP: null, updatedAt: null },
      { ARS: 1400, VES: 70, COP: 4200 },
      '2026-12-29T20:00:00Z'
    );

    expect(mergeLiveRates(previous, { ARS: null, VES: null, COP: null })).toEqual(previous);
  });

  it('updates only currencies with valid incoming rates', () => {
    const previous = {
      ARS: 1400,
      VES: 70,
      COP: 4200,
      updatedAt: '2026-12-29T20:00:00Z'
    };

    expect(
      mergeLiveRates(previous, { ARS: 1450, VES: null, COP: 4300 }, '2026-12-29T20:05:00Z')
    ).toEqual({
      ARS: 1450,
      VES: 70,
      COP: 4300,
      updatedAt: '2026-12-29T20:05:00Z'
    });

  });

  it('keeps partial VES and COP responses independently', () => {
    const previous = {
      ARS: 1400,
      VES: 70,
      COP: 4200,
      updatedAt: '2026-12-29T20:00:00Z'
    };

    expect(mergeLiveRates(previous, { ARS: 1450, VES: 72, COP: null })).toEqual({
      ARS: 1450,
      VES: 72,
      COP: 4200,
      updatedAt: '2026-12-29T20:00:00Z'
    });
  });
});
