import type { Handler } from '@netlify/functions';
import {
  handleAdminRequest,
  readAdminEnv
} from '../../src/server/admin-service.ts';

export const handler: Handler = async function (event) {
  return handleAdminRequest(
    {
      httpMethod: event.httpMethod,
      headers: event.headers,
      body: event.body
    },
    readAdminEnv(process.env)
  );
};
