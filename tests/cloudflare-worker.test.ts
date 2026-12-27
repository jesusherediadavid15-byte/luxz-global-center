import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { handleWorkerRequest, type WorkerEnv } from '../worker/index.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

function createEnv(overrides: Partial<WorkerEnv> = {}): WorkerEnv {
  return {
    ASSETS: {
      fetch: vi.fn(async () => new Response('asset', { status: 200 }))
    },
    ...overrides
  };
}

function apiRequest(path: string, method = 'GET'): Request {
  return new Request(`https://luxz.example${path}`, { method });
}

describe('Cloudflare Worker routes', () => {
  it('serves public Supabase configuration through /api/public-config', async () => {
    const env = createEnv({
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'publishable-key'
    });

    const response = await handleWorkerRequest(apiRequest('/api/public-config'), env);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      url: 'https://example.supabase.co',
      key: 'publishable-key'
    });
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it('routes each known API path to its handler', async () => {
    const env = createEnv();

    const coverage = await handleWorkerRequest(apiRequest('/api/central-one'), env);
    expect(coverage.status).toBe(503);

    const catalog = await handleWorkerRequest(apiRequest('/api/centralone-catalog'), env);
    expect(catalog.status).toBe(503);

    const payment = await handleWorkerRequest(apiRequest('/api/create-payment', 'POST'), env);
    expect(payment.status).toBe(503);

    const verify = await handleWorkerRequest(
      apiRequest('/api/verify-binance-deposit', 'POST'),
      env
    );
    expect(verify.status).toBe(503);

    const adminOps = await handleWorkerRequest(apiRequest('/api/admin-ops'), env);
    expect(adminOps.status).toBe(503);

    const adminCatalog = await handleWorkerRequest(apiRequest('/api/admin-catalog'), env);
    expect(adminCatalog.status).toBe(503);

    const siteTheme = await handleWorkerRequest(apiRequest('/api/site-theme'), env);
    expect(siteTheme.status).toBe(200);

    const adminTheme = await handleWorkerRequest(apiRequest('/api/admin-theme'), env);
    expect(adminTheme.status).toBe(503);

    const mpConfig = await handleWorkerRequest(apiRequest('/api/mercadopago-config'), env);
    expect(mpConfig.status).toBe(200);

    const adminMp = await handleWorkerRequest(apiRequest('/api/admin-mercadopago'), env);
    expect(adminMp.status).toBe(503);

    const mpReceipt = await handleWorkerRequest(apiRequest('/api/mercadopago-receipt'), env);
    expect(mpReceipt.status).toBe(503);

    const adminGems = await handleWorkerRequest(apiRequest('/api/admin-gems'), env);
    expect(adminGems.status).toBe(503);

    const redeemGems = await handleWorkerRequest(apiRequest('/api/redeem-gems', 'POST'), env);
    expect(redeemGems.status).toBe(503);

    const rates = await handleWorkerRequest(apiRequest('/api/exchange-rates', 'POST'), env);
    expect(rates.status).toBe(405);

    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it('returns JSON 404 with no-store for unknown API paths', async () => {
    const env = createEnv();

    const response = await handleWorkerRequest(apiRequest('/api/does-not-exist'), env);

    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-type')).toContain('application/json');
    await expect(response.json()).resolves.toEqual({ error: 'Ruta no encontrada' });
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it('delegates non-API requests to the ASSETS binding unchanged', async () => {
    const assetResponse = new Response('<svg></svg>', {
      status: 200,
      headers: { 'content-type': 'image/svg+xml' }
    });
    const fetchAsset = vi.fn(async () => assetResponse);
    const env = createEnv({ ASSETS: { fetch: fetchAsset } });
    const request = apiRequest('/images/logos/free-fire.svg');

    const response = await handleWorkerRequest(request, env);

    expect(fetchAsset).toHaveBeenCalledTimes(1);
    expect(fetchAsset).toHaveBeenCalledWith(request);
    expect(response).toBe(assetResponse);
  });

  it('exposes the module worker fetch entrypoint', async () => {
    const env = createEnv({
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'publishable-key'
    });

    const response = await worker.fetch(apiRequest('/api/public-config'), env);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      url: 'https://example.supabase.co',
      key: 'publishable-key'
    });
  });
});
