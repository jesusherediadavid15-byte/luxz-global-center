import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { API_ENDPOINTS } from '../public/api-endpoints.ts';

describe('frontend API endpoints', () => {
  it('uses Cloudflare Worker API routes', () => {
    expect(API_ENDPOINTS).toEqual({
      publicConfig: '/api/public-config',
      siteTheme: '/api/site-theme',
      exchangeRates: '/api/exchange-rates',
      centralOne: '/api/central-one',
      centralOneCatalog: '/api/centralone-catalog',
      createPayment: '/api/create-payment',
      verifyBinanceDeposit: '/api/verify-binance-deposit',
      adminOps: '/api/admin-ops',
      adminCatalog: '/api/admin-catalog',
      adminTheme: '/api/admin-theme'
    });
  });

  it('uses the shared endpoint constants from browser modules', () => {
    const expectations: Array<[string, string]> = [
      ['public/account.ts', 'API_ENDPOINTS.publicConfig'],
      ['public/catalog.ts', 'API_ENDPOINTS.exchangeRates'],
      ['public/catalog.ts', 'API_ENDPOINTS.centralOneCatalog'],
      ['public/wallet-purchase.ts', 'API_ENDPOINTS.createPayment'],
      ['public/wallet-binance-verify.ts', 'API_ENDPOINTS.verifyBinanceDeposit'],
      ['public/admin-client.ts', 'API_ENDPOINTS.adminOps'],
      ['public/admin-catalog-client.ts', 'API_ENDPOINTS.adminCatalog'],
      ['public/site-theme.ts', 'API_ENDPOINTS.siteTheme'],
      ['public/admin-theme-client.ts', 'API_ENDPOINTS.adminTheme']
    ];

    for (const [file, expectedReference] of expectations) {
      const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
      expect(source).toContain("from './api-endpoints'");
      expect(source).toContain(expectedReference);
      expect(source).not.toContain('/.netlify/functions/');
    }
  });
});
