// Rutas públicas del Worker de Cloudflare consumidas por el frontend.
export const API_ENDPOINTS = {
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
} as const;
