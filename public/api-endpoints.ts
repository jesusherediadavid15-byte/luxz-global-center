// Rutas públicas del Worker de Cloudflare consumidas por el frontend.
export const API_ENDPOINTS = {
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
} as const;
