import { handleAdminCatalog } from '../src/server/admin-catalog.ts';
import { handleAdminOps } from '../src/server/admin-ops.ts';
import { handleAdminPricing } from '../src/server/admin-pricing.ts';
import { handleCentralOne, handleCentralOneCatalog } from '../src/server/central-one.ts';
import { handleCreatePayment } from '../src/server/create-payment.ts';
import type { ServerEnv } from '../src/server/env.ts';
import { handleExchangeRates } from '../src/server/exchange-rates.ts';
import { handleAdminGems, handleRedeemGems } from '../src/server/gems.ts';
import { jsonResponse } from '../src/server/http.ts';
import {
  handleAdminMercadoPago,
  handleMercadoPagoConfig,
  handleMercadoPagoReceipt
} from '../src/server/mercadopago.ts';
import { handlePublicConfig } from '../src/server/public-config.ts';
import { handleAdminTheme, handleSiteTheme } from '../src/server/site-theme.ts';
import { handleVerifyBinanceDeposit } from '../src/server/verify-binance-deposit.ts';
import { listSyncSettings } from '../src/server/admin-pricing-repo.ts';
import { runCentralOneSync } from '../src/server/central-one-sync-service.ts';

export type WorkerEnv = ServerEnv & {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
};

type ApiRoute = (request: Request, env: WorkerEnv) => Response | Promise<Response>;

const API_ROUTES: Record<string, ApiRoute> = {
  '/api/public-config': (request, env) => handlePublicConfig(request.method, env),
  '/api/site-theme': (request, env) => handleSiteTheme(request, env),
  '/api/mercadopago-config': (request, env) => handleMercadoPagoConfig(request, env),
  '/api/exchange-rates': (request, env) => handleExchangeRates(request.method, { env }),
  '/api/central-one': (request, env) => handleCentralOne(request.method, env),
  '/api/centralone-catalog': (request, env) => handleCentralOneCatalog(request.method, env),
  '/api/create-payment': (request, env) => handleCreatePayment(request, env),
  '/api/redeem-gems': (request, env) => handleRedeemGems(request, env),
  '/api/verify-binance-deposit': (request, env) => handleVerifyBinanceDeposit(request, env),
  '/api/mercadopago-receipt': (request, env) => handleMercadoPagoReceipt(request, env),
  '/api/admin-ops': (request, env) => handleAdminOps(request, env),
  '/api/admin-catalog': (request, env) => handleAdminCatalog(request, env),
  '/api/admin-theme': (request, env) => handleAdminTheme(request, env),
  '/api/admin-mercadopago': (request, env) => handleAdminMercadoPago(request, env),
  '/api/admin-gems': (request, env) => handleAdminGems(request, env),
  '/api/admin-pricing': (request, env) => handleAdminPricing(request, env)
};

export async function handleWorkerRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const { pathname } = new URL(request.url);
  const route = API_ROUTES[pathname];

  if (route) return route(request, env);

  if (pathname.startsWith('/api/')) {
    return jsonResponse(
      { error: 'Ruta no encontrada' },
      404,
      { 'cache-control': 'no-store' }
    );
  }

  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleWorkerRequest(request, env);
  },
  async scheduled(_event: unknown, env: WorkerEnv): Promise<void> {
    const url = env.SUPABASE_URL?.trim();
    const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim();
    const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    const apiKey = env.CENTRALONE_API_KEY?.trim();
    if (!url || !publishableKey || !serviceRoleKey || !apiKey) return;
    const config = { url, publishableKey, serviceRoleKey };
    const settings = (await listSyncSettings(config))[0];
    if (!settings?.frequency_hours) return;
    const next = settings.next_sync_at ? new Date(settings.next_sync_at).getTime() : 0;
    if (next && Date.now() < next) return;
    await runCentralOneSync(config, apiKey, settings);
  }
};
