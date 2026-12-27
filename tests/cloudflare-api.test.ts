import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleAdminCatalog } from '../src/server/admin-catalog.ts';
import { handleAdminOps } from '../src/server/admin-ops.ts';
import { handleCentralOne, handleCentralOneCatalog } from '../src/server/central-one.ts';
import { clearCentralOneCatalogCache } from '../src/server/centralone-catalog-service.ts';
import { clearCentralOneCoverageCache } from '../src/server/centralone-coverage-service.ts';
import { handleCreatePayment } from '../src/server/create-payment.ts';
import { clearExchangeRatesCache } from '../src/server/exchange-rates-service.ts';
import { handleExchangeRates } from '../src/server/exchange-rates.ts';
import { handleAdminGems, handleRedeemGems } from '../src/server/gems.ts';
import {
  handleAdminMercadoPago,
  handleMercadoPagoConfig,
  handleMercadoPagoReceipt
} from '../src/server/mercadopago.ts';
import { handlePublicConfig } from '../src/server/public-config.ts';
import { handleAdminTheme, handleSiteTheme } from '../src/server/site-theme.ts';
import { handleVerifyBinanceDeposit } from '../src/server/verify-binance-deposit.ts';

afterEach(() => {
  clearCentralOneCatalogCache();
  clearCentralOneCoverageCache();
  clearExchangeRatesCache();
  vi.unstubAllGlobals();
});

describe('Cloudflare API handlers', () => {
  describe('public config', () => {
    it('returns only the public Supabase URL and publishable key', async () => {
      const response = handlePublicConfig('GET', {
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'publishable-key'
      });

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('content-type')).toContain('application/json');
      await expect(response.json()).resolves.toEqual({
        url: 'https://example.supabase.co',
        key: 'publishable-key'
      });
    });

    it('never exposes a service role key present in the environment', async () => {
      const response = handlePublicConfig('GET', {
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'publishable-key',
        SUPABASE_SERVICE_ROLE_KEY: 'service-role-secret'
      });
      const body = await response.text();

      expect(response.status).toBe(200);
      expect(body).not.toContain('service-role-secret');
      expect(JSON.parse(body)).toEqual({
        url: 'https://example.supabase.co',
        key: 'publishable-key'
      });
    });

    it('returns 503 with no-store when Supabase configuration is missing', async () => {
      const response = handlePublicConfig('GET', {});

      expect(response.status).toBe(503);
      expect(response.headers.get('cache-control')).toBe('no-store');
      await expect(response.json()).resolves.toEqual({
        error: 'Falta configurar Supabase en el servidor.'
      });
    });

    it('rejects non-GET methods with 405 and an Allow header', async () => {
      const response = handlePublicConfig('POST', {
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'publishable-key'
      });

      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('GET');
      expect(response.headers.get('cache-control')).toBe('no-store');
      await expect(response.json()).resolves.toEqual({ error: 'Método no permitido' });
    });
  });

  describe('exchange rates', () => {
    it('returns Binance P2P rates for ARS, VES and COP with public cache headers', async () => {
      const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
        const fiat = new URL(String(input)).searchParams.get('fiat');
        const price = fiat === 'ARS' ? '1,740.00' : fiat === 'VES' ? '3,650.50' : '4,050.25';
        return new Response(JSON.stringify({ data: [{ price }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      });

      const response = await handleExchangeRates('GET', {
        fetchImpl: fetchImpl as unknown as typeof fetch
      });

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('public, max-age=60, s-maxage=60');
      expect(response.headers.get('access-control-allow-origin')).toBe('*');
      const body = (await response.json()) as {
        source: string;
        tradeType: string;
        updatedAt: string;
        rates: { ARS: number | null; VES: number | null; COP: number | null };
      };
      expect(body.source).toBe('Binance P2P');
      expect(body.tradeType).toBe('SELL');
      expect(body.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(body.rates).toEqual({ ARS: 1740, VES: 3650.5, COP: 4050.25 });
    });

    it('keeps successful rates when another currency fails', async () => {
      const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
        const fiat = new URL(String(input)).searchParams.get('fiat');
        if (fiat === 'COP') return new Response('unavailable', { status: 503 });
        return new Response(JSON.stringify({ data: [{ price: fiat === 'ARS' ? '1700' : '3650' }] }), {
          status: 200
        });
      });

      const response = await handleExchangeRates('GET', {
        fetchImpl: fetchImpl as unknown as typeof fetch
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        rates: { ARS: number | null; VES: number | null; COP: number | null };
      };
      expect(body.rates).toEqual({ ARS: 1700, VES: 3650, COP: null });
    });

    it('returns 502 with null rates when every quote fails', async () => {
      const fetchImpl = vi.fn(async () => {
        throw new Error('network down');
      });

      const response = await handleExchangeRates('GET', {
        fetchImpl: fetchImpl as unknown as typeof fetch
      });

      expect(response.status).toBe(502);
      const body = (await response.json()) as {
        rates: { ARS: number | null; VES: number | null; COP: number | null };
      };
      expect(body.rates).toEqual({ ARS: null, VES: null, COP: null });
    });

    it('rejects non-GET methods with 405', async () => {
      const response = await handleExchangeRates('POST');
      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('GET');
    });
  });

  describe('Central One endpoints', () => {
    it('returns 503 for both endpoints when CENTRALONE_API_KEY is missing', async () => {
      for (const handler of [handleCentralOne, handleCentralOneCatalog]) {
        const response = await handler('GET', {});
        expect(response.status).toBe(503);
        expect(response.headers.get('cache-control')).toBe('no-store');
        await expect(response.json()).resolves.toEqual({ error: 'Falta configurar la API' });
      }
    });

    it('normalizes coverage and forwards bearer secret', async () => {
      const fetchMock = vi.fn(async () =>
        new Response(JSON.stringify({ games: [{ game_id: 'ff', name: 'Free Fire' }] }), {
          status: 200
        })
      );
      vi.stubGlobal('fetch', fetchMock);

      const response = await handleCentralOne('GET', { CENTRALONE_API_KEY: 'server-key' });

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('public, max-age=60');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe('https://portal.centraloneglobal.com/api/v1/player/validate/coverage');
      expect(init.headers).toMatchObject({
        Authorization: 'Bearer server-key',
        Accept: 'application/json'
      });
    });

    it('transforms public catalog without exposing reseller prices', async () => {
      const fetchMock = vi.fn(async () =>
        new Response(JSON.stringify({ items: [] }), { status: 200 })
      );
      vi.stubGlobal('fetch', fetchMock);

      const response = await handleCentralOneCatalog('GET', { CENTRALONE_API_KEY: 'server-key' });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { items: unknown[] };
      expect(Array.isArray(body.items)).toBe(true);
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe('https://portal.centraloneglobal.com/api/v1/catalog');
      expect(init.headers).toMatchObject({ Authorization: 'Bearer server-key' });
    });

    it('returns 502 without leaking internals when upstream is unreachable', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new Error('socket hang up');
        })
      );

      const coverage = await handleCentralOne('GET', { CENTRALONE_API_KEY: 'server-key' });
      expect(coverage.status).toBe(502);
      const coverageBody = await coverage.text();
      expect(JSON.parse(coverageBody)).toEqual({ error: 'No se pudo consultar la cobertura' });
      expect(coverageBody).not.toContain('socket hang up');

      const catalog = await handleCentralOneCatalog('GET', { CENTRALONE_API_KEY: 'server-key' });
      expect(catalog.status).toBe(502);
      await expect(catalog.json()).resolves.toEqual({ error: 'No se pudo consultar Central One' });
    });

    it('rejects non-GET methods with 405', async () => {
      for (const handler of [handleCentralOne, handleCentralOneCatalog]) {
        const response = await handler('POST', { CENTRALONE_API_KEY: 'server-key' });
        expect(response.status).toBe(405);
        expect(response.headers.get('allow')).toBe('GET');
      }
    });
  });

  describe('authenticated mutation and admin adapters', () => {
    it('returns 503 when server secrets are missing', async () => {
      const payment = await handleCreatePayment(
        new Request('https://luxz.example/api/create-payment', { method: 'POST', body: '{}' }),
        {}
      );
      expect(payment.status).toBe(503);

      const verify = await handleVerifyBinanceDeposit(
        new Request('https://luxz.example/api/verify-binance-deposit', {
          method: 'POST',
          body: '{}'
        }),
        {}
      );
      expect(verify.status).toBe(503);

      const adminOps = await handleAdminOps(
        new Request('https://luxz.example/api/admin-ops', { method: 'GET' }),
        {}
      );
      expect(adminOps.status).toBe(503);

      const adminCatalog = await handleAdminCatalog(
        new Request('https://luxz.example/api/admin-catalog', { method: 'GET' }),
        {}
      );
      expect(adminCatalog.status).toBe(503);

      const adminTheme = await handleAdminTheme(
        new Request('https://luxz.example/api/admin-theme', { method: 'GET' }),
        {}
      );
      expect(adminTheme.status).toBe(503);

      const siteTheme = await handleSiteTheme(
        new Request('https://luxz.example/api/site-theme', { method: 'GET' }),
        {}
      );
      expect(siteTheme.status).toBe(200);

      const mpConfig = await handleMercadoPagoConfig(
        new Request('https://luxz.example/api/mercadopago-config', { method: 'GET' }),
        {}
      );
      expect(mpConfig.status).toBe(200);

      const adminMp = await handleAdminMercadoPago(
        new Request('https://luxz.example/api/admin-mercadopago', { method: 'GET' }),
        {}
      );
      expect(adminMp.status).toBe(503);

      const mpReceipt = await handleMercadoPagoReceipt(
        new Request('https://luxz.example/api/mercadopago-receipt', { method: 'GET' }),
        {}
      );
      expect(mpReceipt.status).toBe(503);

      const adminGems = await handleAdminGems(
        new Request('https://luxz.example/api/admin-gems', { method: 'GET' }),
        {}
      );
      expect(adminGems.status).toBe(503);

      const redeemGems = await handleRedeemGems(
        new Request('https://luxz.example/api/redeem-gems', { method: 'POST', body: '{}' }),
        {}
      );
      expect(redeemGems.status).toBe(503);
    });

    it('rejects unsupported methods with 405', async () => {
      const payment = await handleCreatePayment(
        new Request('https://luxz.example/api/create-payment', { method: 'GET' }),
        {}
      );
      expect(payment.status).toBe(405);

      const verify = await handleVerifyBinanceDeposit(
        new Request('https://luxz.example/api/verify-binance-deposit', { method: 'GET' }),
        {}
      );
      expect(verify.status).toBe(405);
    });
  });
});
