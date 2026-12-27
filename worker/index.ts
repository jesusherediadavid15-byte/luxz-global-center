import { handleAdminCatalog } from '../src/server/admin-catalog.ts';
import { handleAdminOps } from '../src/server/admin-ops.ts';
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
  '/api/admin-gems': (request, env) => handleAdminGems(request, env)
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
  }
};
