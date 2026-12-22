import { describe, expect, it, vi } from 'vitest';
import {
  extractBearerToken,
  validateRequestOrigin
} from '../src/server/origin-guard.ts';
import { handleCreatePayment } from '../src/server/create-payment-service.ts';
import { handleVerifyBinanceDeposit } from '../src/server/verify-binance-deposit-service.ts';

describe('server origin guard and bearer helper', () => {
  it('extracts Bearer tokens case-insensitively', () => {
    expect(extractBearerToken({ Authorization: 'Bearer abc.def' })).toBe('abc.def');
    expect(extractBearerToken({ authorization: 'bearer token-123' })).toBe('token-123');
    expect(extractBearerToken({ authorization: 'Basic xyz' })).toBeNull();
    expect(extractBearerToken({})).toBeNull();
  });

  it('allows absent Origin and matching host or configured env origins', () => {
    expect(validateRequestOrigin({ host: 'localhost:8888' }).allowed).toBe(true);
    expect(
      validateRequestOrigin({ origin: 'http://localhost:8888', host: 'localhost:8888' }).allowed
    ).toBe(true);
    expect(
      validateRequestOrigin(
        {
          origin: 'https://luxz.netlify.app',
          'x-forwarded-host': 'luxz.netlify.app',
          'x-forwarded-proto': 'https'
        },
        {}
      ).allowed
    ).toBe(true);
    expect(
      validateRequestOrigin(
        { origin: 'https://custom.example.com', host: 'luxz.netlify.app' },
        { ALLOWED_ORIGINS: 'https://custom.example.com, https://other.example.com' }
      ).allowed
    ).toBe(true);
  });

  it('rejects foreign or malformed Origin headers', () => {
    expect(
      validateRequestOrigin(
        { origin: 'https://evil.example', host: 'luxz.netlify.app', 'x-forwarded-proto': 'https' },
        { URL: 'https://luxz.netlify.app' }
      )
    ).toEqual({ allowed: false, reason: 'Origen no permitido.' });

    expect(
      validateRequestOrigin({ origin: 'not-a-valid-origin', host: 'luxz.netlify.app' }).allowed
    ).toBe(false);
  });

  it('blocks cross-origin POST in both create-payment and verify-binance-deposit with 403', async () => {
    const crossOriginHeaders = {
      origin: 'https://evil.example',
      host: 'luxz.netlify.app',
      'x-forwarded-proto': 'https',
      authorization: 'Bearer tok'
    };

    const payRes = await handleCreatePayment(
      { httpMethod: 'POST', headers: crossOriginHeaders, body: '{}' },
      {
        centralOneApiKey: 'c1',
        marginPercent: 3,
        supabase: { url: 'https://example.supabase.co', publishableKey: 'p', serviceRoleKey: 's' },
        originEnv: { URL: 'https://luxz.netlify.app' }
      },
      {
        verifyUserToken: vi.fn(),
        fetchCatalog: vi.fn(),
        executePurchase: vi.fn()
      }
    );
    expect(payRes.statusCode).toBe(403);

    const verifyRes = await handleVerifyBinanceDeposit(
      { httpMethod: 'POST', headers: crossOriginHeaders, body: '{}' },
      {
        binance: { apiKey: 'k', apiSecret: 'sec' },
        supabase: { url: 'https://example.supabase.co', publishableKey: 'p', serviceRoleKey: 's' },
        originEnv: { URL: 'https://luxz.netlify.app' }
      },
      {
        verifyUserToken: vi.fn(),
        findDeposit: vi.fn(),
        fetchTransactions: vi.fn(),
        approveDeposit: vi.fn()
      }
    );
    expect(verifyRes.statusCode).toBe(403);
  });
});
