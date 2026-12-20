import { describe, expect, it, vi } from 'vitest';
import {
  extractDepositCodes,
  findMatchingBinancePayTransaction,
  isValidDepositCode,
  signBinanceQuery,
  type RawBinancePayTransaction
} from '../src/server/binance-pay-service.ts';
import {
  handleVerifyBinanceDeposit,
  type VerifyDepositDeps,
  type VerifyDepositEnv
} from '../src/server/verify-binance-deposit-service.ts';
import { verifyBinanceDeposit } from '../public/wallet-binance-verify.ts';

const CODE = 'LXZ-A1B2C3D4E5';
const CREATED_MS = Date.parse('2026-12-20T16:00:00Z');
const EXPIRES_MS = Date.parse('2026-12-20T16:30:00Z');

const validEnv: VerifyDepositEnv = {
  binance: { apiKey: 'test-key', apiSecret: 'test-secret' },
  supabase: {
    url: 'https://example.supabase.co',
    publishableKey: 'pub-key',
    serviceRoleKey: 'srv-key'
  }
};

function makeDeps(overrides?: Partial<VerifyDepositDeps>): VerifyDepositDeps {
  return {
    verifyUserToken: vi.fn().mockResolvedValue({ id: 'user-1', email: 'u@example.com' }),
    findDeposit: vi.fn().mockResolvedValue({
      id: 'dep-1',
      user_id: 'user-1',
      method: 'Binance',
      amount_usdt: '1.50',
      status: 'pendiente',
      deposit_code: CODE,
      created_at: '2026-12-20T16:00:00Z',
      expires_at: '2026-12-20T16:30:00Z',
      binance_transaction_id: null
    }),
    fetchTransactions: vi.fn().mockResolvedValue([]),
    approveDeposit: vi.fn().mockResolvedValue({
      deposit_id: 'dep-1',
      status: 'aprobado',
      amount_usdt: '1.50',
      already_approved: false
    }),
    ...overrides
  };
}

describe('Binance Pay verification matching and security', () => {
  it('validates and extracts LXZ deposit codes safely', () => {
    expect(isValidDepositCode(CODE)).toBe(true);
    expect(isValidDepositCode('lxz-a1b2c3d4e5')).toBe(true);
    expect(isValidDepositCode('LXZ-SHORT')).toBe(false);
    expect(isValidDepositCode('OTHER-1234567890')).toBe(false);
    expect(extractDepositCodes(`pago recarga ${CODE.toLowerCase()} gracias`)).toEqual([CODE]);
    expect(extractDepositCodes('sin codigo')).toEqual([]);
  });

  it('produces deterministic HMAC-SHA256 signatures', () => {
    const a = signBinanceQuery('timestamp=1234567890', 'secret');
    const b = signBinanceQuery('timestamp=1234567890', 'secret');
    expect(a).toBe(b);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
  });

  it('matches only incoming USDT transactions with exact code, amount, and time window', () => {
    const baseTx: RawBinancePayTransaction = {
      transactionId: 'TX-VALID-1',
      orderId: 'ORD-1',
      note: `Recarga ${CODE}`,
      orderType: 'C2C',
      transactionTime: CREATED_MS + 120_000,
      amount: '1.50',
      currency: 'USDT'
    };

    const match = findMatchingBinancePayTransaction(
      [
        { ...baseTx, transactionId: 'TX-OUT', amount: '-1.50' },
        { ...baseTx, transactionId: 'TX-CUR', currency: 'BTC' },
        { ...baseTx, transactionId: 'TX-AMT', amount: '1.49' },
        { ...baseTx, transactionId: 'TX-OLD', transactionTime: CREATED_MS - 120_000 },
        { ...baseTx, transactionId: 'TX-LATE', transactionTime: EXPIRES_MS + 120_000 },
        { ...baseTx, transactionId: 'TX-NOCODE', note: 'hello' },
        baseTx
      ],
      {
        depositCode: CODE,
        expectedAmountUsdt: 1.5,
        createdAtMs: CREATED_MS,
        expiresAtMs: EXPIRES_MS
      }
    );

    expect(match).toEqual({
      transactionId: 'TX-VALID-1',
      orderId: 'ORD-1',
      amountUsdt: 1.5,
      currency: 'USDT',
      transactionTimeMs: CREATED_MS + 120_000
    });
  });

  it('rejects non-POST, unconfigured env, missing token, and invalid codes', async () => {
    const deps = makeDeps();
    expect(
      (await handleVerifyBinanceDeposit({ httpMethod: 'GET', headers: {} }, validEnv, deps))
        .statusCode
    ).toBe(405);
    expect(
      (
        await handleVerifyBinanceDeposit(
          { httpMethod: 'POST', headers: {} },
          { binance: null, supabase: null },
          deps
        )
      ).statusCode
    ).toBe(503);
    expect(
      (
        await handleVerifyBinanceDeposit(
          { httpMethod: 'POST', headers: {}, body: JSON.stringify({ depositCode: CODE }) },
          validEnv,
          deps
        )
      ).statusCode
    ).toBe(401);
    expect(
      (
        await handleVerifyBinanceDeposit(
          {
            httpMethod: 'POST',
            headers: { authorization: 'Bearer tok' },
            body: JSON.stringify({ depositCode: 'BAD' })
          },
          validEnv,
          deps
        )
      ).statusCode
    ).toBe(400);
  });

  it('denies cross-user deposit verification without calling Binance', async () => {
    const deps = makeDeps({
      verifyUserToken: vi.fn().mockResolvedValue({ id: 'other-user', email: 'x@example.com' })
    });
    const res = await handleVerifyBinanceDeposit(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({ depositCode: CODE })
      },
      validEnv,
      deps
    );
    expect(res.statusCode).toBe(404);
    expect(deps.fetchTransactions).not.toHaveBeenCalled();
    expect(deps.approveDeposit).not.toHaveBeenCalled();
  });

  it('returns idempotent 200 without re-querying Binance when already approved', async () => {
    const deps = makeDeps({
      findDeposit: vi.fn().mockResolvedValue({
        id: 'dep-1',
        user_id: 'user-1',
        method: 'Binance',
        amount_usdt: '1.50',
        status: 'aprobado',
        deposit_code: CODE,
        created_at: '2026-12-20T16:00:00Z',
        expires_at: '2026-12-20T16:30:00Z',
        binance_transaction_id: 'TX-1'
      })
    });
    const res = await handleVerifyBinanceDeposit(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({ depositCode: CODE })
      },
      validEnv,
      deps
    );
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ status: 'aprobado', alreadyApproved: true });
    expect(deps.fetchTransactions).not.toHaveBeenCalled();
  });

  it('returns 202 pendiente when payment has not appeared yet', async () => {
    const deps = makeDeps({ fetchTransactions: vi.fn().mockResolvedValue([]) });
    const res = await handleVerifyBinanceDeposit(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({ depositCode: CODE })
      },
      validEnv,
      deps
    );
    expect(res.statusCode).toBe(202);
    expect(JSON.parse(res.body)).toMatchObject({ status: 'pendiente', depositCode: CODE });
    expect(deps.approveDeposit).not.toHaveBeenCalled();
  });

  it('approves a matching Binance Pay transaction and never leaks secrets', async () => {
    const deps = makeDeps({
      fetchTransactions: vi.fn().mockResolvedValue([
        {
          transactionId: 'TX-OK-99',
          orderId: 'ORD-99',
          note: CODE,
          orderType: 'C2C',
          transactionTime: CREATED_MS + 60_000,
          amount: '1.50',
          currency: 'USDT',
          payerInfo: { binanceId: 'SECRET_PAYER' }
        } as RawBinancePayTransaction
      ])
    });

    const res = await handleVerifyBinanceDeposit(
      {
        httpMethod: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: JSON.stringify({ depositCode: CODE })
      },
      validEnv,
      deps
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('test-secret');
    expect(res.body).not.toContain('srv-key');
    expect(res.body).not.toContain('SECRET_PAYER');
    expect(deps.approveDeposit).toHaveBeenCalledWith(validEnv.supabase, {
      depositId: 'dep-1',
      userId: 'user-1',
      binanceTransactionId: 'TX-OK-99',
      amountUsdt: 1.5
    });
  });

  it('maps frontend responses cleanly for approved, pending, and HTML fallback', async () => {
    const approved = await verifyBinanceDeposit(
      'tok',
      CODE,
      vi.fn().mockResolvedValue(
        Response.json({ status: 'aprobado', message: 'Acreditado' }, { status: 200 })
      )
    );
    expect(approved).toEqual({ approved: true, pending: false, message: 'Acreditado' });

    const pending = await verifyBinanceDeposit(
      'tok',
      CODE,
      vi.fn().mockResolvedValue(
        Response.json({ status: 'pendiente', message: 'Aún pendiente' }, { status: 202 })
      )
    );
    expect(pending).toEqual({ approved: false, pending: true, message: 'Aún pendiente' });

    const html = await verifyBinanceDeposit(
      'tok',
      CODE,
      vi.fn().mockResolvedValue(
        new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
      )
    );
    expect(html.approved).toBe(false);
    expect(html.message).toContain('Netlify Dev');
  });
});
