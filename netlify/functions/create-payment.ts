import type { Handler } from '@netlify/functions';
import {
  handleCreatePayment,
  readCreatePaymentEnv
} from '../../src/server/create-payment-service.ts';

export const handler: Handler = async function (event) {
  return handleCreatePayment(
    {
      httpMethod: event.httpMethod,
      headers: event.headers,
      body: event.body
    },
    readCreatePaymentEnv(process.env)
  );
};
