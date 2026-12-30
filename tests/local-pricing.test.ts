import { describe, expect, it } from 'vitest';
import {
  LOCAL_PRICE_MARGIN_PERCENT,
  applyLocalPriceMargin,
  calculateLocalPrice,
  formatLocalPrice
} from '../public/local-pricing';

describe('local pricing', () => {
  it('uses a single configurable 2 percent local margin', () => {
    expect(LOCAL_PRICE_MARGIN_PERCENT).toBe(2);
    expect(applyLocalPriceMargin(1000, 'ARS')).toBe(1020);
    expect(applyLocalPriceMargin(1000, 'VES')).toBe(1020);
    expect(applyLocalPriceMargin(1000, 'COP')).toBe(1020);
  });

  it('rounds local results up according to currency precision', () => {
    expect(applyLocalPriceMargin(1000.004, 'VES')).toBe(1020.01);
    expect(applyLocalPriceMargin(1000.4, 'COP')).toBe(1021);
  });

  it('derives all local currencies from the same shared calculation', () => {
    expect(calculateLocalPrice(10, 100, 'ARS')).toBe(1020);
    expect(calculateLocalPrice(10, 100, 'VES')).toBe(1020);
    expect(calculateLocalPrice(10, 100, 'COP')).toBe(1020);
  });

  it('formats consistent local prices', () => {
    expect(formatLocalPrice(1020, 'ARS')).toBe('$1.020 ARS');
    expect(formatLocalPrice(1020.01, 'VES')).toBe('Bs. 1.020,01');
    expect(formatLocalPrice(1021, 'COP')).toBe('$ 1.021 COP');
  });

  it('derives the marked-up result from the base only', () => {
    const base = 1000;
    expect(applyLocalPriceMargin(base, 'ARS')).toBe(1020);
    expect(applyLocalPriceMargin(base, 'ARS')).not.toBe(1040.4);
  });

  it('rejects invalid inputs', () => {
    expect(calculateLocalPrice(Number.NaN, 100, 'ARS')).toBeNull();
    expect(calculateLocalPrice(10, 0, 'VES')).toBeNull();
  });
});
