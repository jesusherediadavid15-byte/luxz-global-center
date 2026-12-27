import { API_ENDPOINTS } from './api-endpoints';
import { normalizeSiteThemePayload, type SiteThemePayload } from './site-theme';

export type AdminThemeLoadResult =
  | { ok: true; theme: SiteThemePayload }
  | { ok: false; message: string };

export type AdminThemeUploadResult =
  | { ok: true; imageUrl: string; message: string }
  | { ok: false; message: string };

export type AdminThemeSaveResult =
  | { ok: true; theme: SiteThemePayload; message: string }
  | { ok: false; message: string };

async function readJsonSafe(response: Response): Promise<Record<string, unknown> | null> {
  if (!response.headers.get('content-type')?.includes('application/json')) return null;
  try {
    const payload = (await response.json()) as unknown;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    return payload as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function fetchAdminSiteTheme(
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<AdminThemeLoadResult> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión.' };
  let response: Response;
  try {
    response = await fetchImpl(API_ENDPOINTS.adminTheme, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store'
    });
  } catch {
    return { ok: false, message: 'No se pudo conectar con la configuración de apariencia.' };
  }

  const body = await readJsonSafe(response);
  if (!body) {
    return {
      ok: false,
      message: 'Requiere ejecutar el Worker de Cloudflare (npm run dev:cloudflare) o estar desplegado en Cloudflare.'
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      message: typeof body.error === 'string' ? body.error : 'No se pudo cargar la apariencia.'
    };
  }
  return { ok: true, theme: normalizeSiteThemePayload(body.theme) };
}

export async function uploadAdminBackgroundImage(
  accessToken: string,
  file: File,
  fetchImpl: typeof fetch = fetch
): Promise<AdminThemeUploadResult> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión.' };
  const formData = new FormData();
  formData.append('file', file);

  let response: Response;
  try {
    response = await fetchImpl(API_ENDPOINTS.adminTheme, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: formData
    });
  } catch {
    return { ok: false, message: 'No se pudo subir la imagen.' };
  }

  const body = await readJsonSafe(response);
  if (!body) {
    return { ok: false, message: 'Respuesta inválida del servidor al subir la imagen.' };
  }
  if (!response.ok || typeof body.imageUrl !== 'string') {
    return {
      ok: false,
      message: typeof body.error === 'string' ? body.error : 'No se pudo subir la imagen.'
    };
  }
  return {
    ok: true,
    imageUrl: body.imageUrl,
    message:
      typeof body.message === 'string'
        ? body.message
        : 'Imagen subida. Guarda la apariencia para aplicarla.'
  };
}

export async function saveAdminSiteTheme(
  accessToken: string,
  payload: SiteThemePayload,
  fetchImpl: typeof fetch = fetch
): Promise<AdminThemeSaveResult> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión.' };
  let response: Response;
  try {
    response = await fetchImpl(API_ENDPOINTS.adminTheme, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        action: 'save_theme',
        defaultTheme: payload.defaultTheme,
        backgroundType: payload.backgroundType,
        backgroundColor: payload.backgroundColor,
        backgroundImageUrl: payload.backgroundImageUrl,
        backgroundOverlay: payload.backgroundOverlay,
        snowEnabled: payload.snowEnabled
      })
    });
  } catch {
    return { ok: false, message: 'No se pudo guardar la apariencia.' };
  }

  const body = await readJsonSafe(response);
  if (!body) return { ok: false, message: 'Respuesta inválida del servidor.' };
  if (!response.ok) {
    return {
      ok: false,
      message: typeof body.error === 'string' ? body.error : 'No se pudo guardar la apariencia.'
    };
  }
  return {
    ok: true,
    theme: normalizeSiteThemePayload(body.theme),
    message: typeof body.message === 'string' ? body.message : 'Apariencia guardada.'
  };
}

export async function resetAdminSiteTheme(
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<AdminThemeSaveResult> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión.' };
  let response: Response;
  try {
    response = await fetchImpl(API_ENDPOINTS.adminTheme, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({ action: 'reset_theme' })
    });
  } catch {
    return { ok: false, message: 'No se pudo restaurar la apariencia.' };
  }

  const body = await readJsonSafe(response);
  if (!body) return { ok: false, message: 'Respuesta inválida del servidor.' };
  if (!response.ok) {
    return {
      ok: false,
      message: typeof body.error === 'string' ? body.error : 'No se pudo restaurar la apariencia.'
    };
  }
  return {
    ok: true,
    theme: normalizeSiteThemePayload(body.theme),
    message: typeof body.message === 'string' ? body.message : 'Apariencia restaurada.'
  };
}
