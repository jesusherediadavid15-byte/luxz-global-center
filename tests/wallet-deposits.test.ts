import { describe, expect, it } from 'vitest';
import {
  WALLET_DEPOSITS_BASE_COLUMNS,
  WALLET_DEPOSITS_FULL_COLUMNS,
  WALLET_DEPOSITS_MISSING_CODES_MESSAGE,
  WALLET_DEPOSITS_MISSING_TABLE_MESSAGE,
  classifyWalletDepositsError,
  formatWalletDepositsError,
  loadWalletDeposits,
  type PostgrestLikeError,
  type WalletDeposit,
  type WalletDepositsQueryClient
} from '../public/wallet-deposits.ts';

function createMockClient(
  responses: Record<string, { data: unknown; error: PostgrestLikeError | null }>
): { client: WalletDepositsQueryClient; calls: string[] } {
  const calls: string[] = [];
  const client: WalletDepositsQueryClient = {
    from(table: string) {
      expect(table).toBe('wallet_deposits');
      return {
        select(columns: string) {
          calls.push(columns);
          return {
            order(column: string, options: { ascending: boolean }) {
              expect(column).toBe('created_at');
              expect(options).toEqual({ ascending: false });
              return {
                limit(count: number) {
                  expect(count).toBe(30);
                  return Promise.resolve(responses[columns] ?? { data: [], error: null });
                }
              };
            }
          };
        }
      };
    }
  };
  return { client, calls };
}

const sampleDeposit: WalletDeposit = {
  amount_usdt: 10,
  method: 'Binance',
  country: 'AR',
  status: 'pendiente',
  payment_reference: null,
  created_at: '2026-12-20T12:00:00Z'
};

describe('wallet deposits error classification and fallback loading', () => {
  it('classifies missing table errors accurately', () => {
    expect(
      classifyWalletDepositsError({
        code: '42P01',
        message: 'relation "public.wallet_deposits" does not exist'
      })
    ).toBe('missing_table');
    expect(
      classifyWalletDepositsError({
        code: 'PGRST205',
        message: "Could not find the table 'public.wallet_deposits' in the schema cache"
      })
    ).toBe('missing_table');
  });

  it('classifies missing deposit_code / expires_at columns separately from missing table', () => {
    expect(
      classifyWalletDepositsError({
        code: '42703',
        message: 'column wallet_deposits.deposit_code does not exist'
      })
    ).toBe('missing_code_columns');
    expect(
      classifyWalletDepositsError({
        code: 'PGRST204',
        message: "Could not find the 'expires_at' column of 'wallet_deposits' in the schema cache"
      })
    ).toBe('missing_code_columns');
  });

  it('does not misclassify unrelated missing columns or RLS errors', () => {
    expect(
      classifyWalletDepositsError({
        code: '42703',
        message: 'column wallet_deposits.payment_reference does not exist'
      })
    ).toBe('other');
    expect(
      classifyWalletDepositsError({
        code: '42501',
        message: 'permission denied for table wallet_deposits'
      })
    ).toBe('other');
  });

  it('returns deposits from full query without falling back when schema is complete', async () => {
    const withCode: WalletDeposit = {
      ...sampleDeposit,
      deposit_code: 'LXZ-ABCDEF1234',
      expires_at: '2026-12-20T12:30:00Z'
    };
    const { client, calls } = createMockClient({
      [WALLET_DEPOSITS_FULL_COLUMNS]: { data: [withCode], error: null }
    });

    const result = await loadWalletDeposits(client);
    expect(calls).toEqual([WALLET_DEPOSITS_FULL_COLUMNS]);
    expect(result).toEqual({
      deposits: [withCode],
      missingCodeColumns: false,
      errorMessage: null
    });
  });

  it('falls back to base columns and still shows deposits when WALLET_CODES_MIGRATION.sql is missing', async () => {
    const { client, calls } = createMockClient({
      [WALLET_DEPOSITS_FULL_COLUMNS]: {
        data: null,
        error: {
          code: 'PGRST204',
          message: "Could not find the 'deposit_code' column of 'wallet_deposits' in the schema cache"
        }
      },
      [WALLET_DEPOSITS_BASE_COLUMNS]: { data: [sampleDeposit], error: null }
    });

    const result = await loadWalletDeposits(client);
    expect(calls).toEqual([WALLET_DEPOSITS_FULL_COLUMNS, WALLET_DEPOSITS_BASE_COLUMNS]);
    expect(result).toEqual({
      deposits: [sampleDeposit],
      missingCodeColumns: true,
      errorMessage: null
    });
  });

  it('reports missing table message only when wallet_deposits itself does not exist', async () => {
    const { client, calls } = createMockClient({
      [WALLET_DEPOSITS_FULL_COLUMNS]: {
        data: null,
        error: {
          code: 'PGRST205',
          message: "Could not find the table 'public.wallet_deposits' in the schema cache"
        }
      }
    });

    const result = await loadWalletDeposits(client);
    expect(calls).toEqual([WALLET_DEPOSITS_FULL_COLUMNS]);
    expect(result).toEqual({
      deposits: [],
      missingCodeColumns: false,
      errorMessage: WALLET_DEPOSITS_MISSING_TABLE_MESSAGE
    });
  });

  it('surfaces real permission/RLS errors instead of blaming WALLET_MIGRATION.sql', async () => {
    const { client } = createMockClient({
      [WALLET_DEPOSITS_FULL_COLUMNS]: {
        data: null,
        error: {
          code: '42501',
          message: 'permission denied for table wallet_deposits'
        }
      }
    });

    const result = await loadWalletDeposits(client);
    expect(result.errorMessage).toContain('permission denied for table wallet_deposits (42501)');
    expect(result.errorMessage).toContain('RLS');
    expect(result.errorMessage).not.toBe(WALLET_DEPOSITS_MISSING_TABLE_MESSAGE);
    expect(formatWalletDepositsError({ code: '42703', message: 'column deposit_code does not exist' })).toBe(
      WALLET_DEPOSITS_MISSING_CODES_MESSAGE
    );
  });

  it('surfaces the fallback error if base query also fails after missing code columns', async () => {
    const { client, calls } = createMockClient({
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
    expect(calls).toEqual([WALLET_DEPOSITS_FULL_COLUMNS, WALLET_DEPOSITS_BASE_COLUMNS]);
    expect(result.errorMessage).toContain('42501');
    expect(result.missingCodeColumns).toBe(false);
  });
});
