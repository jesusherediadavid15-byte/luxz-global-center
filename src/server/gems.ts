import type { ServerEnv } from './env.ts';
import {
  handleAdminGemsRequest,
  handleRedeemGemsRequest,
  readGemsEnv
} from './gems-service.ts';
import { headersToRecord, toWebResponse } from './http.ts';

export async function handleAdminGems(request: Request, env: ServerEnv): Promise<Response> {
  const body = request.method === 'POST' ? await request.text() : null;
  const result = await handleAdminGemsRequest(
    {
      httpMethod: request.method,
      headers: headersToRecord(request.headers),
      body
    },
    readGemsEnv(env)
  );
  return toWebResponse(result);
}

export async function handleRedeemGems(request: Request, env: ServerEnv): Promise<Response> {
  const body = request.method === 'POST' ? await request.text() : null;
  const result = await handleRedeemGemsRequest(
    {
      httpMethod: request.method,
      headers: headersToRecord(request.headers),
      body
    },
    readGemsEnv(env)
  );
  return toWebResponse(result);
}
