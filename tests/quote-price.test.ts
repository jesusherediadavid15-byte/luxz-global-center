// Runtime validation coverage for Binance quote parsing.
import { describe, expect, it } from 'vitest';
import { findPrice } from '../src/server/quote-price.ts';

describe('Binance quote parsing', () => {
  it('reads a valid direct quote', () => {
    expect(findPrice({ price: '12.50' })).toBe(12.5);
  });

  it('finds a quote nested in a provider response', () => {
    expect(findPrice({ data: [{ result: { quotePrice: '3,250.75' } }] })).toBe(3250.75);
  });

  it('ignores invalid and non-positive prices', () => {
    expect(findPrice({ price: 'not-a-price' })).toBeNull();
    expect(findPrice({ rate: 0 })).toBeNull();
    expect(findPrice({ unitPrice: -1 })).toBeNull();
  });

  it('stops descending beyond the supported response depth', () => {
    expect(findPrice({ a: { b: { c: { d: { e: { f: { price: 4 } } } } } } })).toBeNull();
  });
});
