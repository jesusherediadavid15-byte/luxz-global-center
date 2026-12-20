import { describe, expect, it, vi } from 'vitest';
import {
  WALLET_DEPOSITS_BASE_COLUMNS,
  WALLET_DEPOSITS_FULL_COLUMNS,
  loadWalletDeposits,
  renderWalletDepositsHtml,
  type WalletDepositClient,
  type WalletDepositQueryResult
} from '../public/wallet-deposits.ts';

function createMockClient(responses: Record<string, WalletDepositQueryResult>) {
  const requestedColumns: string[] = [];

  const client: WalletDepositClient = {
    from: vi.fn((table: string) => ({
      select: vi.fn((columns: string) => {
        requestedColumns.push(`${table}:${columns}`);
        return {
          order: vi.fn(() => ({
            limit: vi.fn(async () => responses[columns] ?? { data: [], error: null })
          }))
        };
      })
    }))
  };

  return { client, requestedColumns };
}

describe('loadWalletDeposits', () => {
  it('returns deposits from the full schema including deposit codes and expiry', async () => {
    const sampleDeposit = {
      amount_usdt: 15.5,
      method: 'Binance',
      country: 'AR',
      status: 'pendiente',
      payment_reference: 'REF-123',
      deposit_code: 'LXZ-ABCDEF1234',
      expires_at: '2026-12-20T15:00:00.000Z',
      created_at: '2026-12-20T14:30:00.000Z'
    };
    const { client, requestedColumns } = createMockClient({
      [WALLET_DEPOSITS_FULL_COLUMNS]: { data: [sampleDeposit], error: null }
    });

    const result = await loadWalletDeposits(client);

    expect(requestedColumns).toEqual([`wallet_deposits:${WALLET_DEPOSITS_FULL_COLUMNS}`]);
    expect(result).toEqual({
      status: 'ok',
      deposits: [sampleDeposit],
      codesSchemaAvailable: true
    });

    const html = renderWalletDepositsHtml(result);
    expect(html).toContain('15.50 USDT · Binance');
    expect(html).toContain('AR · pendiente');
    expect(html).toContain('Código: LXZ-ABCDEF1234');
    expect(html).toContain('Ref.: REF-123');
    expect(html).not.toContain('WALLET_MIGRATION.sql');
  });

  it('falls back to base columns when deposit_code or expires_at is missing (42703)', async () => {
    const baseDeposit = {
      amount_usdt: 20,
      method: 'Mercado Pago',
      country: 'AR',
      status: 'pendiente',
      payment_reference: 'MP-999',
      created_at: '2026-12-20T14:00:00.000Z'
    };
    const { client, requestedColumns } = createMockClient({
      [WALLET_DEPOSITS_FULL_COLUMNS]: {
        data: null,
        error: {
          code: '42703',
          message: 'column wallet_deposits.deposit_code does not exist'
        }
      },
      [WALLET_DEPOSITS_BASE_COLUMNS]: {
        data: [baseDeposit],
        error: null
      }
    });

    const result = await loadWalletDeposits(client);

    expect(requestedColumns).toEqual([
      `wallet_deposits:${WALLET_DEPOSITS_FULL_COLUMNS}`,
      `wallet_deposits:${WALLET_DEPOSITS_BASE_COLUMNS}`
    ]);
    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.codesSchemaAvailable).toBe(false);
      expect(result.deposits).toEqual([baseDeposit]);
      expect(result.warning).toContain('WALLET_CODES_MIGRATION.sql');
    }

    const html = renderWalletDepositsHtml(result);
    expect(html).toContain('20.00 USDT · Mercado Pago');
    expect(html).toContain('Ref.: MP-999');
    expect(html).toContain('WALLET_CODES_MIGRATION.sql');
    expect(html).not.toContain('WALLET_MIGRATION.sql');
  });

  it('falls back to base columns when PostgREST schema cache lacks expires_at (PGRST204)', async () => {
    const baseDeposit = {
      amount_usdt: 5.25,
      method: 'Binance',
      country: 'VE',
      status: 'aprobado',
      created_at: '2026-12-20T13:00:00.000Z'
    };
    const { client } = createMockClient({
      [WALLET_DEPOSITS_FULL_COLUMNS]: {
        data: null,
        error: {
          code: 'PGRST204',
          message: "Could not find the 'expires_at' column of 'wallet_deposits' in the schema cache"
        }
      },
      [WALLET_DEPOSITS_BASE_COLUMNS]: {
        data: [baseDeposit],
        error: null
      }
    });

    const result = await loadWalletDeposits(client);

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.deposits).toEqual([baseDeposit]);
      expect(result.codesSchemaAvailable).toBe(false);
    }
  });

  it('returns the fallback error if base column query also fails', async () => {
    const { client } = createMockClient({
      [WALLET_DEPOSITS_FULL_COLUMNS]: {
        data: null,
        error: {
          code: '42703',
          message: 'column wallet_deposits.deposit_code does not exist'
        }
      },
      [WALLET_DEPOSITS_BASE_COLUMNS]: {
        data: null,
        error: {
          code: '42501',
          message: 'permission denied for table wallet_deposits'
        }
      }
    });

    const result = await loadWalletDeposits(client);

    expect(result.status).toBe('error');
    if (result.status === 'error') {
      expect(result.message).toContain('42501');
      expect(result.message).not.toContain('Las solicitudes aparecerán al ejecutar WALLET_MIGRATION.sql');
    }
  });

  it('reports missing table error when wallet_deposits does not exist (42P01)', async () => {
    const { client } = createMockClient({
      [WALLET_DEPOSITS_FULL_COLUMNS]: {
        data: null,
        error: {
          code: '42P01',
          message: 'relation "public.wallet_deposits" does not exist'
        }
      }
    });

    const result = await loadWalletDeposits(client);

    expect(result.status).toBe('error');
    if (result.status === 'error') {
      expect(result.message).toContain('WALLET_MIGRATION.sql');
    }
  });

  it('reports schema cache reload hint when PostgREST cannot find wallet_deposits (PGRST205)', async () => {
    const { client } = createMockClient({
      [WALLET_DEPOSITS_FULL_COLUMNS]: {
        data: null,
        error: {
          code: 'PGRST205',
          message: "Could not find the table 'public.wallet_deposits' in the schema cache"
        }
      }
    });

    const result = await loadWalletDeposits(client);

    expect(result.status).toBe('error');
    if (result.status === 'error') {
      expect(result.message).toContain('WALLET_MIGRATION.sql');
      expect(result.message).toContain("NOTIFY pgrst, 'reload schema'");
    }
  });

  it('reports RLS/permission details instead of blaming WALLET_MIGRATION.sql on 42501', async () => {
    const { client } = createMockClient({
      [WALLET_DEPOSITS_FULL_COLUMNS]: {
        data: null,
        error: {
          code: '42501',
          message: 'permission denied for table wallet_deposits',
          hint: 'Grant SELECT to authenticated.'
        }
      }
    });

    const result = await loadWalletDeposits(client);

    expect(result.status).toBe('error');
    if (result.status === 'error') {
      expect(result.message).toContain('42501');
      expect(result.message).toContain('RLS');
      expect(result.message).toContain('Grant SELECT to authenticated.');
      expect(result.message).not.toContain('WALLET_MIGRATION.sql');
    }
  });

  it('reports actual error details for unexpected failures', async () => {
    const { client } = createMockClient({
      [WALLET_DEPOSITS_FULL_COLUMNS]: {
        data: null,
        error: {
          code: 'PGRST301',
          message: 'JWT expired'
        }
      }
    });

    const result = await loadWalletDeposits(client);

    expect(result.status).toBe('error');
    if (result.status === 'error') {
      expect(result.message).toContain('No se pudieron cargar tus depósitos (código PGRST301).');
      expect(result.message).toContain('PGRST301');
      expect(result.message).toContain('JWT expired');
      expect(result.message).not.toContain('WALLET_MIGRATION.sql');
    }
  });

  it('renders an empty state when there are no deposits', async () => {
    const { client } = createMockClient({
      [WALLET_DEPOSITS_FULL_COLUMNS]: { data: [], error: null }
    });

    const result = await loadWalletDeposits(client);

    expect(renderWalletDepositsHtml(result)).toBe('<p>No tienes solicitudes de depósito.</p>');
  });

  it('escapes HTML in deposit rows and error messages', () => {
    const errorHtml = renderWalletDepositsHtml({
      status: 'error',
      message: '<script>alert("x")</script>',
      error: { message: '<script>alert("x")</script>' }
    });
    expect(errorHtml).toBe('<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>');

    const rowHtml = renderWalletDepositsHtml({
      status: 'ok',
      codesSchemaAvailable: true,
      deposits: [
        {
          amount_usdt: 10,
          method: 'Binance <b>bad</b>',
          country: 'CO',
          status: 'pendiente',
          deposit_code: 'LXZ-<img src=x>',
          payment_reference: "a'b",
          created_at: '2026-12-20T12:00:00.000Z'
        }
      ]
    });
    expect(rowHtml).toContain('Binance &lt;b&gt;bad&lt;/b&gt;');
    expect(rowHtml).toContain('Código: LXZ-&lt;img src=x&gt;');
    expect(rowHtml).toContain('Ref.: a&#39;b');
    expect(rowHtml).not.toContain('<img src=x>');
  });
});
