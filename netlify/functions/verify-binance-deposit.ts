import type { Handler } from '@netlify/functions';
import {
  handleVerifyBinanceDeposit,
  readVerifyDepositEnv
} from '../../src/server/verify-binance-deposit-service.ts';

export const handler: Handler = async function (event) {
  return handleVerifyBinanceDeposit(
    {
      httpMethod: event.httpMethod,
      headers: event.headers,
      body: event.body
    },
    readVerifyDepositEnv(process.env)
  );
};
