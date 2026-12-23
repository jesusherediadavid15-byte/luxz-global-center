import type { Handler } from '@netlify/functions';
import {
  handleAdminCatalogRequest,
  readAdminCatalogEnv
} from '../../src/server/admin-catalog-service.ts';

export const handler: Handler = async function (event) {
  return handleAdminCatalogRequest(
    {
      httpMethod: event.httpMethod,
      headers: event.headers ?? {},
      queryStringParameters: event.queryStringParameters,
      body: event.body
    },
    readAdminCatalogEnv(process.env)
  );
};
