import { describe, expect, it } from 'vitest';
import { readPublicConfigResponse } from '../public/public-config-response.ts';

describe('public Supabase configuration response', () => {
  it('explains that Netlify Dev is needed when Vite returns HTML', async () => {
    const response = new Response('<!doctype html>', {
      headers: { 'content-type': 'text/html' }
    });

    await expect(readPublicConfigResponse(response)).rejects.toThrow(
      'Ejecuta el proyecto con Netlify Dev'
    );
  });

  it('returns the configured public URL and publishable key', async () => {
    const response = Response.json(
      { url: 'https://example.supabase.co', key: 'public-key' },
      { status: 200 }
    );

    await expect(readPublicConfigResponse(response)).resolves.toEqual({
      url: 'https://example.supabase.co',
      key: 'public-key'
    });
  });

  it('surfaces a JSON function error without parsing it as a success response', async () => {
    const response = Response.json({ error: 'Supabase no está configurado.' }, { status: 503 });

    await expect(readPublicConfigResponse(response)).rejects.toThrow(
      'Supabase no está configurado.'
    );
  });
});
