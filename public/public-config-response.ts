export type PublicConfig = {
  url: string;
  key: string;
};

const localFunctionHelp =
  'No se pudo acceder a la configuración de Supabase. Ejecuta el proyecto con Netlify Dev; Vite por sí solo no ejecuta las funciones de Netlify.';

export async function readPublicConfigResponse(response: Response): Promise<PublicConfig> {
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error(localFunctionHelp);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('La función de configuración devolvió una respuesta JSON inválida.');
  }

  if (!response.ok) {
    if (
      typeof payload === 'object' &&
      payload !== null &&
      'error' in payload &&
      typeof payload.error === 'string'
    ) {
      throw new Error(payload.error);
    }
    throw new Error('No se pudo cargar la configuración pública de Supabase.');
  }

  if (
    typeof payload !== 'object' ||
    payload === null ||
    !('url' in payload) ||
    !('key' in payload) ||
    typeof payload.url !== 'string' ||
    typeof payload.key !== 'string' ||
    !payload.url ||
    !payload.key
  ) {
    throw new Error('La configuración pública de Supabase está incompleta.');
  }

  return { url: payload.url, key: payload.key };
}
