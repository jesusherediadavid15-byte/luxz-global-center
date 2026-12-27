import type { ServerEnv } from './env.ts';
import { headersToRecord, queryParamsToRecord, toWebResponse } from './http.ts';
import {
  handleAdminMercadoPagoRequest,
  handleMercadoPagoReceiptRequest,
  handlePublicMercadoPagoConfig,
  readMercadoPagoEnv,
  type UploadedReceiptFile
} from './mercadopago-service.ts';

export async function handleMercadoPagoConfig(request: Request, env: ServerEnv): Promise<Response> {
  const result = await handlePublicMercadoPagoConfig(
    { httpMethod: request.method },
    readMercadoPagoEnv(env)
  );
  return toWebResponse(result);
}

export async function handleAdminMercadoPago(request: Request, env: ServerEnv): Promise<Response> {
  const body = request.method === 'POST' ? await request.text() : null;
  const result = await handleAdminMercadoPagoRequest(
    {
      httpMethod: request.method,
      headers: headersToRecord(request.headers),
      body
    },
    readMercadoPagoEnv(env)
  );
  return toWebResponse(result);
}

export async function handleMercadoPagoReceipt(
  request: Request,
  env: ServerEnv
): Promise<Response> {
  const headers = headersToRecord(request.headers);
  const queryStringParameters = queryParamsToRecord(request.url);
  const fields: Record<string, string> = {};
  let uploadedFile: UploadedReceiptFile | null = null;

  if (request.method === 'POST') {
    const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
    if (contentType.includes('multipart/form-data')) {
      try {
        const formData = await request.formData();
        formData.forEach((value, key) => {
          if (typeof value === 'string') {
            fields[key] = value;
          } else if (key === 'file' && 'arrayBuffer' in value) {
            // handled below
          }
        });
        const entry = formData.get('file');
        if (entry && typeof entry === 'object' && 'arrayBuffer' in entry) {
          const file = entry as File;
          uploadedFile = {
            name: typeof file.name === 'string' ? file.name : 'receipt',
            type: typeof file.type === 'string' ? file.type : '',
            bytes: new Uint8Array(await file.arrayBuffer())
          };
        }
      } catch {
        uploadedFile = null;
      }
    }
  }

  const result = await handleMercadoPagoReceiptRequest(
    {
      httpMethod: request.method,
      headers,
      queryStringParameters,
      fields,
      uploadedFile
    },
    readMercadoPagoEnv(env)
  );
  return toWebResponse(result);
}
