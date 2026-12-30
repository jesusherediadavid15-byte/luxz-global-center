import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCentralOneSync } from '../src/server/central-one-sync-service.ts';

const config = {
  url: 'https://example.supabase.co',
  publishableKey: 'publishable',
  serviceRoleKey: 'service-role'
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Central One synchronization', () => {
  it('applies the configured commercial margin once and preserves manual products', async () => {
    const requests: Array<{ url: string; method: string; body: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? init.body : '';
      requests.push({ url, method, body });
      if (url.includes('/catalog_price_overrides?select=')) {
        return Response.json([
          {
            sku: 'C1-1VV8KDEM',
            mode: 'manual',
            manual_usdt: 99,
            automatic_usdt: null,
            sale_usdt: 99,
            central_one_cost_usdt: null,
            is_active: true,
            last_synced_at: null,
            updated_at: '2026-12-29T00:00:00Z'
          }
        ]);
      }
      if (url.includes('/central_one_sync_settings')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/central_one_sync_history')) {
        return new Response(null, { status: 201 });
      }
      if (url.includes('/catalog_price_overrides?on_conflict=sku')) {
        return new Response(null, { status: 201 });
      }
      return new Response('unexpected', { status: 500 });
    }));

    const fetchCentralOne = vi.fn(async () =>
      Response.json({
        items: [
          { sku: 'C1-1VV8KDEM', reseller_price: '1.00', in_stock: true },
          { sku: 'C1-XRYZEHKP', reseller_price: '2.00', in_stock: true }
        ]
      })
    );

    const result = await runCentralOneSync(
      config,
      'api-key',
      {
        id: true,
        frequency_hours: 6,
        margin_percent: 3,
        last_sync_at: null,
        next_sync_at: null,
        last_status: 'pending',
        last_error: null,
        updated_at: '2026-12-29T00:00:00Z'
      },
      fetchCentralOne as typeof fetch
    );

    expect(result).toEqual({ checked: 2, updated: 1, errors: 0 });
    const automaticWrites = requests.filter((request) => request.url.includes('/catalog_price_overrides'));
    expect(automaticWrites).toHaveLength(2);
    expect(JSON.parse(automaticWrites[1]?.body ?? '{}')).toMatchObject({
      sku: 'C1-XRYZEHKP',
      mode: 'automatic',
      automatic_usdt: 2.06,
      sale_usdt: 2.06
    });
  });

  it('keeps prior prices and records an error if Central One fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/central_one_sync_settings')) return new Response(null, { status: 204 });
      if (url.includes('/central_one_sync_history')) return new Response(null, { status: 201 });
      return new Response('unexpected', { status: 500 });
    }));

    await expect(
      runCentralOneSync(
        config,
        'api-key',
        {
          id: true,
          frequency_hours: 6,
          margin_percent: 3,
          last_sync_at: null,
          next_sync_at: null,
          last_status: 'pending',
          last_error: null,
          updated_at: '2026-12-29T00:00:00Z'
        },
        vi.fn(async () => {
          throw new Error('Central One no responde');
        }) as typeof fetch
      )
    ).rejects.toThrow('Central One no responde');
  });
});
