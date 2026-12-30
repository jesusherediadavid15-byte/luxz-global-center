import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { API_ENDPOINTS } from '../public/api-endpoints.ts';

describe('frontend API endpoints', () => {
  it('uses Cloudflare Worker API routes', () => {
    expect(API_ENDPOINTS).toEqual({
      publicConfig: '/api/public-config',
      siteTheme: '/api/site-theme',
      mercadoPagoConfig: '/api/mercadopago-config',
      exchangeRates: '/api/exchange-rates',
      centralOne: '/api/central-one',
      centralOneCatalog: '/api/centralone-catalog',
      createPayment: '/api/create-payment',
      redeemGems: '/api/redeem-gems',
      verifyBinanceDeposit: '/api/verify-binance-deposit',
      mercadoPagoReceipt: '/api/mercadopago-receipt',
      adminOps: '/api/admin-ops',
      adminCatalog: '/api/admin-catalog',
      adminTheme: '/api/admin-theme',
      adminMercadoPago: '/api/admin-mercadopago',
      adminGems: '/api/admin-gems',
      adminPricing: '/api/admin-pricing'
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
      ['public/admin-pricing-client.ts', 'API_ENDPOINTS.adminPricing'],
      ['public/site-theme.ts', 'API_ENDPOINTS.siteTheme'],
      ['public/admin-theme-client.ts', 'API_ENDPOINTS.adminTheme'],
      ['public/mercadopago-client.ts', 'API_ENDPOINTS.mercadoPagoConfig'],
      ['public/mercadopago-client.ts', 'API_ENDPOINTS.adminMercadoPago'],
      ['public/mercadopago-client.ts', 'API_ENDPOINTS.mercadoPagoReceipt'],
      ['public/gems-client.ts', 'API_ENDPOINTS.adminGems'],
      ['public/gems-client.ts', 'API_ENDPOINTS.redeemGems']
    ];

    for (const [file, expectedReference] of expectations) {
      const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
      expect(source).toContain("from './api-endpoints'");
      expect(source).toContain(expectedReference);
      expect(source).not.toContain('/.netlify/functions/');
    }
  });
});
