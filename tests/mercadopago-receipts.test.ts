import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MERCADO_PAGO_CONFIG,
  MAX_RECEIPT_IMAGE_BYTES,
  isValidReceiptPath,
  normalizeAlias,
  normalizeCvu
} from '../src/server/mercadopago-types.ts';
import {
  clearMercadoPagoConfigCache,
  handleAdminMercadoPagoRequest,
  handleMercadoPagoReceiptRequest,
  handlePublicMercadoPagoConfig,
  type AdminMercadoPagoDeps,
  type MercadoPagoEnv,
  type ReceiptDeps
} from '../src/server/mercadopago-service.ts';
import { clearMemoryRateLimits } from '../src/server/rate-limiter.ts';

const configuredEnv: MercadoPagoEnv = {
  supabase: {
    url: 'https://example.supabase.co',
    publishableKey: 'pub-key',
    serviceRoleKey: 'srv-key'
  },
  centralOneApiKey: 'c1-key',
  marginPercent: 3,
  originEnv: { URL: 'https://luxz.example' }
};

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const DEPOSIT_ID = '33333333-3333-4333-8333-333333333333';
const VALID_RECEIPT_PATH = `deposits/${USER_ID}/receipt-1700000000000-44444444-4444-4444-8444-444444444444.png`;

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d
]);
const SVG_BYTES = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

function makeAdminDeps(overrides: Partial<AdminMercadoPagoDeps> = {}): AdminMercadoPagoDeps {
  return {
    verifyUserToken: vi.fn(async () => ({ id: USER_ID, email: 'admin@luxz.example' })),
    getRole: vi.fn(async () => 'admin' as const),
    fetchConfig: vi.fn(async () => ({ ...DEFAULT_MERCADO_PAGO_CONFIG })),
    saveConfig: vi.fn(async (_cfg, input) => ({
      cvu: input.cvu,
      alias: input.alias,
      holder: input.holder,
      note: input.note,
      configured: Boolean(input.cvu || input.alias),
      updatedAt: '2026-12-27T12:00:00.000Z'
    })),
    recordAudit: vi.fn(async () => undefined),
    invalidateCache: vi.fn(async () => undefined),
    ...overrides
  };
}

function makeReceiptDeps(overrides: Partial<ReceiptDeps> = {}): ReceiptDeps {
  return {
    verifyUserToken: vi.fn(async () => ({ id: USER_ID, email: 'buyer@luxz.example' })),
    getRole: vi.fn(async () => null),
    uploadReceipt: vi.fn(async () => ({ objectPath: VALID_RECEIPT_PATH })),
    createSignedUrl: vi.fn(async () => 'https://example.supabase.co/storage/v1/object/sign/payment-receipts/token'),
    attachDeposit: vi.fn(async () => ({ id: DEPOSIT_ID, receiptPath: VALID_RECEIPT_PATH })),
    fetchCatalog: vi.fn(async () => ({
      items: [
        {
          sku: 'C1-1VV8KDEM',
          status: 'active',
          in_stock: true,
          reseller_price: 1.0,
          currency: 'USDT'
        }
      ]
    })),
    loadDynamicCatalog: vi.fn(async () => ({ games: [], items: [] })),
    executeOrder: vi.fn(async () => ({
      order_ids: ['55555555-5555-4555-8555-555555555555'],
      total_usdt: 1.03,
      item_count: 1,
      already_processed: false
    })),
    ...overrides
  };
}

describe('Mercado Pago validators', () => {
  it('validates CVU (22 digits), Alias, and private receipt paths', () => {
    expect(normalizeCvu('00000031 00000000 000000')).toBe('0000003100000000000000');
    expect(normalizeCvu('12345')).toBeNull();
    expect(normalizeAlias('luxz.global.mp')).toBe('luxz.global.mp');
    expect(normalizeAlias('a')).toBeNull();
    expect(normalizeAlias('bad alias!')).toBeNull();

    expect(isValidReceiptPath(VALID_RECEIPT_PATH)).toBe(true);
    expect(isValidReceiptPath(`deposits/${USER_ID}/../secret.png`)).toBe(false);
    expect(isValidReceiptPath(`deposits/${USER_ID}/evil.svg`)).toBe(false);
  });
});

describe('Mercado Pago public and admin config endpoints', () => {
  beforeEach(() => {
    clearMercadoPagoConfigCache();
    clearMemoryRateLimits();
  });

  it('serves defaults when unconfigured and caches configured values publicly', async () => {
    const def = await handlePublicMercadoPagoConfig({ httpMethod: 'GET' }, {
      supabase: null,
      centralOneApiKey: null,
      marginPercent: 3
    });
    expect(def.statusCode).toBe(200);
    expect(def.headers['Cache-Control']).toBe('no-store');
    expect(JSON.parse(def.body).configured).toBe(false);

    const post = await handlePublicMercadoPagoConfig({ httpMethod: 'POST' }, configuredEnv);
    expect(post.statusCode).toBe(405);

    const fetchConfig = vi.fn(async () => ({
      cvu: '0000003100000000000000',
      alias: 'luxz.mp',
      holder: 'Luxz',
      note: null,
      configured: true,
      updatedAt: null
    }));
    const ok = await handlePublicMercadoPagoConfig({ httpMethod: 'GET' }, configuredEnv, {
      fetchConfig
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['Cache-Control']).toBe('public, max-age=60, s-maxage=60');
    expect(JSON.parse(ok.body).cvu).toBe('0000003100000000000000');
  });

  it('requires admin/owner role, validates CVU, audits, and invalidates cache', async () => {
    const headers = {
      host: 'luxz.example',
      origin: 'https://luxz.example',
      authorization: 'Bearer tok'
    };

    const nonAdmin = await handleAdminMercadoPagoRequest(
      { httpMethod: 'GET', headers },
      configuredEnv,
      makeAdminDeps({ getRole: vi.fn(async () => null) })
    );
    expect(nonAdmin.statusCode).toBe(403);

    const badCvu = await handleAdminMercadoPagoRequest(
      {
        httpMethod: 'POST',
        headers,
        body: JSON.stringify({ action: 'save_mercadopago', cvu: '1234', alias: '' })
      },
      configuredEnv,
      makeAdminDeps()
    );
    expect(badCvu.statusCode).toBe(400);

    const deps = makeAdminDeps();
    const saved = await handleAdminMercadoPagoRequest(
      {
        httpMethod: 'POST',
        headers,
        body: JSON.stringify({
          action: 'save_mercadopago',
          cvu: '0000003100000000000000',
          alias: 'luxz.mp',
          holder: 'Luxz Global',
          note: 'Monto exacto en ARS'
        })
      },
      configuredEnv,
      deps
    );
    expect(saved.statusCode).toBe(200);
    expect(deps.saveConfig).toHaveBeenCalledTimes(1);
    expect(deps.recordAudit).toHaveBeenCalledTimes(1);
    expect(deps.invalidateCache).toHaveBeenCalledTimes(1);
  });
});

describe('Mercado Pago receipt upload and private signed URL endpoint', () => {
  beforeEach(() => {
    clearMemoryRateLimits();
  });

  const headers = {
    host: 'luxz.example',
    origin: 'https://luxz.example',
    authorization: 'Bearer tok'
  };

  it('authorizes signed URLs for the owner of the receipt and admins, blocking other users', async () => {
    const deps = makeReceiptDeps();

    const own = await handleMercadoPagoReceiptRequest(
      { httpMethod: 'GET', headers, queryStringParameters: { path: VALID_RECEIPT_PATH } },
      configuredEnv,
      deps
    );
    expect(own.statusCode).toBe(200);
    expect(JSON.parse(own.body).signedUrl).toContain('/storage/v1/object/sign/');

    const otherPath = `deposits/${OTHER_USER_ID}/receipt-1700000000000-44444444-4444-4444-8444-444444444444.png`;
    const blocked = await handleMercadoPagoReceiptRequest(
      { httpMethod: 'GET', headers, queryStringParameters: { path: otherPath } },
      configuredEnv,
      deps
    );
    expect(blocked.statusCode).toBe(403);

    const adminAllowed = await handleMercadoPagoReceiptRequest(
      { httpMethod: 'GET', headers, queryStringParameters: { path: otherPath } },
      configuredEnv,
      makeReceiptDeps({ getRole: vi.fn(async () => 'admin' as const) })
    );
    expect(adminAllowed.statusCode).toBe(200);

    const traversal = await handleMercadoPagoReceiptRequest(
      {
        httpMethod: 'GET',
        headers,
        queryStringParameters: { path: `deposits/${USER_ID}/../secret.png` }
      },
      configuredEnv,
      deps
    );
    expect(traversal.statusCode).toBe(400);
  });

  it('rejects SVG/oversized uploads and attaches valid deposit receipts', async () => {
    const deps = makeReceiptDeps();

    const badFormat = await handleMercadoPagoReceiptRequest(
      {
        httpMethod: 'POST',
        headers,
        fields: { mode: 'deposit', depositId: DEPOSIT_ID },
        uploadedFile: { name: 'bad.svg', type: 'image/svg+xml', bytes: SVG_BYTES }
      },
      configuredEnv,
      deps
    );
    expect(badFormat.statusCode).toBe(400);
    expect(deps.uploadReceipt).not.toHaveBeenCalled();

    const tooLarge = await handleMercadoPagoReceiptRequest(
      {
        httpMethod: 'POST',
        headers,
        fields: { mode: 'deposit', depositId: DEPOSIT_ID },
        uploadedFile: {
          name: 'huge.png',
          type: 'image/png',
          bytes: new Uint8Array(MAX_RECEIPT_IMAGE_BYTES + 1)
        }
      },
      configuredEnv,
      deps
    );
    expect(tooLarge.statusCode).toBe(413);

    const ok = await handleMercadoPagoReceiptRequest(
      {
        httpMethod: 'POST',
        headers,
        fields: { mode: 'deposit', depositId: DEPOSIT_ID },
        uploadedFile: { name: 'cap.png', type: 'image/png', bytes: PNG_BYTES }
      },
      configuredEnv,
      deps
    );
    expect(ok.statusCode).toBe(200);
    expect(deps.uploadReceipt).toHaveBeenCalledTimes(1);
    expect(deps.attachDeposit).toHaveBeenCalledWith(
      configuredEnv.supabase,
      expect.objectContaining({ userId: USER_ID, depositId: DEPOSIT_ID })
    );
  });

  it('creates pending Mercado Pago orders with authoritative server price and uploaded receipt', async () => {
    const deps = makeReceiptDeps();
    const ok = await handleMercadoPagoReceiptRequest(
      {
        httpMethod: 'POST',
        headers,
        fields: {
          mode: 'order',
          idempotencyKey: 'lgc_mp_order_1234567890',
          items: JSON.stringify([
            { sku: 'C1-1VV8KDEM', priceUsdt: 0.01, playerData: { ffUid: '123456789' } }
          ])
        },
        uploadedFile: { name: 'cap.png', type: 'image/png', bytes: PNG_BYTES }
      },
      configuredEnv,
      deps
    );
    expect(ok.statusCode).toBe(200);
    expect(deps.executeOrder).toHaveBeenCalledWith(
      configuredEnv.supabase,
      expect.objectContaining({
        userId: USER_ID,
        idempotencyKey: 'lgc_mp_order_1234567890',
        receiptPath: VALID_RECEIPT_PATH,
        items: [
          expect.objectContaining({
            sku: 'C1-1VV8KDEM',
            price_usdt: 1.03
          })
        ]
      })
    );
  });
});
