import { describe, expect, it, vi } from 'vitest';
import { loadExchangeRates } from '../src/server/exchange-rates-service.ts';

describe('exchange rates service (ARS, VES, COP)', () => {
  it('fetches ARS, VES, and COP from Binance P2P', async () => {
    const mockFetch = vi.fn(async (input: URL | RequestInfo) => {
      const fiat = new URL(String(input)).searchParams.get('fiat');
      const prices: Record<string, string> = {
        ARS: '1425.5',
        VES: '68.2',
        COP: '4250'
      };
      return Response.json({ data: [{ price: prices[fiat ?? ''] }] });
    });

    const result = await loadExchangeRates(mockFetch as typeof fetch, () => new Date('2026-12-21T20:00:00Z'));
    expect(result).toEqual({
      source: 'Binance P2P',
      tradeType: 'SELL',
      updatedAt: '2026-12-21T20:00:00.000Z',
      rates: {
        ARS: 1425.5,
        VES: 68.2,
        COP: 4250
      }
    });
  });

  it('keeps working rates when one fiat query fails', async () => {
    const mockFetch = vi.fn(async (input: URL | RequestInfo) => {
      const fiat = new URL(String(input)).searchParams.get('fiat');
      if (fiat === 'VES') {
        return new Response('err', { status: 503 });
      }
      return Response.json({ data: [{ price: fiat === 'ARS' ? '1430' : '4200' }] });
    });

    const result = await loadExchangeRates(mockFetch as typeof fetch);
    expect(result.rates).toEqual({
      ARS: 1430,
      VES: null,
      COP: 4200
    });
  });
});
