import type { ServerEnv } from './env.ts';
import { headersToRecord, toWebResponse } from './http.ts';
import {
  handleAdminSiteThemeRequest,
  handlePublicSiteThemeRequest,
  readSiteThemeEnv,
  type UploadedBackgroundFile
} from './site-theme-service.ts';

export async function handleSiteTheme(request: Request, env: ServerEnv): Promise<Response> {
  const result = await handlePublicSiteThemeRequest(
    { httpMethod: request.method },
    readSiteThemeEnv(env)
  );
  return toWebResponse(result);
}

export async function handleAdminTheme(request: Request, env: ServerEnv): Promise<Response> {
  const headers = headersToRecord(request.headers);
  let body: string | null = null;
  let uploadedFile: UploadedBackgroundFile | null = null;

  if (request.method === 'POST') {
    const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
    if (contentType.includes('multipart/form-data')) {
      try {
        const formData = await request.formData();
        const entry = formData.get('file');
        if (entry && typeof entry === 'object' && 'arrayBuffer' in entry) {
          const file = entry as File;
          const bytes = new Uint8Array(await file.arrayBuffer());
          uploadedFile = {
            name: typeof file.name === 'string' ? file.name : 'background',
            type: typeof file.type === 'string' ? file.type : '',
            bytes
          };
        } else {
          uploadedFile = { name: '', type: '', bytes: new Uint8Array(0) };
        }
      } catch {
        uploadedFile = { name: '', type: '', bytes: new Uint8Array(0) };
      }
    } else {
      body = await request.text();
    }
  }

  const result = await handleAdminSiteThemeRequest(
    {
      httpMethod: request.method,
      headers,
      body,
      uploadedFile
    },
    readSiteThemeEnv(env)
  );
  return toWebResponse(result);
}
