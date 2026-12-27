import { API_ENDPOINTS } from './api-endpoints';
import type { WalletPurchaseItemInput } from './wallet-purchase';

export type AdminGemSettings = {
  gemsPerUsdt: number;
  updatedAt: string | null;
};

export type AdminSkuGemRule = {
  sku: string;
  bonusGems: number;
  redeemEnabled: boolean;
  redeemGemsOverride: number | null;
  updatedAt: string | null;
};

export type AdminGemCatalogItem = {
  sku: string;
  gameId: string;
  gameName: string;
  name: string;
  group: string | null;
};

export type AdminGemsLoadResult =
  | {
      ok: true;
      settings: AdminGemSettings;
      rules: AdminSkuGemRule[];
      catalogItems: AdminGemCatalogItem[];
    }
  | { ok: false; message: string };

export function stripLegacyBonoSuffix(name: string): string {
  return name.replace(/\s*\+\s*bono$/i, '').trim();
}

export function formatBonusGemsLabel(bonusGems: number | null | undefined): string {
  const count = typeof bonusGems === 'number' && Number.isFinite(bonusGems) ? Math.floor(bonusGems) : 0;
  if (count <= 0) return '';
  return count === 1 ? '+ 1 Luxz Gema' : `+ ${count.toLocaleString('es-AR')} Luxz Gemas`;
}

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

export async function fetchAdminGemsConfig(
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<AdminGemsLoadResult> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión.' };
  let response: Response;
  try {
    response = await fetchImpl(API_ENDPOINTS.adminGems, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store'
    });
  } catch {
    return { ok: false, message: 'No se pudo conectar con la gestión de Luxz Gemas.' };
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
      message: typeof body.error === 'string' ? body.error : 'No se pudo cargar Luxz Gemas.'
    };
  }

  const rawSettings = (body.settings ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    settings: {
      gemsPerUsdt: Number(rawSettings.gemsPerUsdt) || 0,
      updatedAt: typeof rawSettings.updatedAt === 'string' ? rawSettings.updatedAt : null
    },
    rules: Array.isArray(body.rules) ? (body.rules as AdminSkuGemRule[]) : [],
    catalogItems: Array.isArray(body.catalogItems)
      ? (body.catalogItems as AdminGemCatalogItem[])
      : []
  };
}

async function postAdminGemsAction(
  accessToken: string,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  if (!accessToken) return { ok: false, message: 'Inicia sesión.' };
  let response: Response;
  try {
    response = await fetchImpl(API_ENDPOINTS.adminGems, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify(payload)
    });
  } catch {
    return { ok: false, message: 'No se pudo guardar en Luxz Gemas.' };
  }

  const body = await readJsonSafe(response);
  if (!body) return { ok: false, message: 'Respuesta inválida del servidor.' };
  if (!response.ok) {
    return {
      ok: false,
      message: typeof body.error === 'string' ? body.error : 'No se pudo guardar el cambio.'
    };
  }
  return {
    ok: true,
    message: typeof body.message === 'string' ? body.message : 'Cambio guardado.'
  };
}

export function saveAdminGlobalGemsRate(
  accessToken: string,
  gemsPerUsdt: number,
  fetchImpl: typeof fetch = fetch
) {
  return postAdminGemsAction(accessToken, { action: 'save_global_rate', gemsPerUsdt }, fetchImpl);
}

export function saveAdminSkuGemRule(
  accessToken: string,
  input: {
    sku: string;
    bonusGems: number;
    redeemEnabled: boolean;
    redeemGemsOverride: number | null;
  },
  fetchImpl: typeof fetch = fetch
) {
  return postAdminGemsAction(accessToken, { action: 'save_sku_rule', ...input }, fetchImpl);
}

export function deleteAdminSkuGemRule(
  accessToken: string,
  sku: string,
  fetchImpl: typeof fetch = fetch
) {
  return postAdminGemsAction(accessToken, { action: 'delete_sku_rule', sku }, fetchImpl);
}

export async function submitGemsRedemption(
  accessToken: string,
  payload: { idempotencyKey: string; items: WalletPurchaseItemInput[] },
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; message: string; balanceAfter?: number } | { ok: false; message: string }> {
  if (!accessToken) {
    return { ok: false, message: 'Inicia sesión en Mi cuenta para canjear Luxz Gemas.' };
  }

  let response: Response;
  try {
    response = await fetchImpl(API_ENDPOINTS.redeemGems, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify(payload)
    });
  } catch {
    return { ok: false, message: 'No se pudo conectar con el servidor de canjes.' };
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
      message: typeof body.error === 'string' ? body.error : 'No se pudo completar el canje.'
    };
  }
  return {
    ok: true,
    message: typeof body.message === 'string' ? body.message : 'Canje confirmado.',
    balanceAfter: typeof body.balanceAfter === 'number' ? body.balanceAfter : undefined
  };
}
