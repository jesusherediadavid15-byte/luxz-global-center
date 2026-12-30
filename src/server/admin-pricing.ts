import {
  listExchangeRates,
  listPriceOverrides,
  listSyncHistory,
  listSyncSettings,
  saveExchangeRates,
  saveSyncSettings,
  upsertPriceOverride
} from './admin-pricing-repo.ts';
import { extractBearerToken, validateRequestOrigin, type HeaderMap } from './origin-guard.ts';
import { getAdminRole, verifySupabaseUserToken, type SupabaseAdminConfig } from './supabase-admin-service.ts';
import type { ServerEnv } from './env.ts';
import { runCentralOneSync } from './central-one-sync-service.ts';

function supabaseConfig(env: ServerEnv): SupabaseAdminConfig | null {
  const url = env.SUPABASE_URL?.trim() ?? '';
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';
  return url && publishableKey && serviceRoleKey ? { url, publishableKey, serviceRoleKey } : null;
}

function respond(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

export async function handleAdminPricing(request: Request, env: ServerEnv): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') {
    return respond(405, { error: 'Método no permitido.' });
  }
  const headers = Object.fromEntries(request.headers.entries());
  const origin = validateRequestOrigin(headers, {
    URL: env.URL,
    DEPLOY_PRIME_URL: env.DEPLOY_PRIME_URL,
    SITE_URL: env.SITE_URL,
    ALLOWED_ORIGINS: env.ALLOWED_ORIGINS
  });
  if (!origin.allowed) return respond(403, { error: origin.reason ?? 'Origen no permitido.' });

  const config = supabaseConfig(env);
  if (!config) return respond(503, { error: 'Supabase no está configurado.' });
  const token = extractBearerToken(headers);
  if (!token) return respond(401, { error: 'Debes iniciar sesión.' });

  const user = await verifySupabaseUserToken(config, token);
  if (!user) return respond(401, { error: 'Sesión inválida.' });
  const role = await getAdminRole(config, user.id);
  if (role !== 'owner') return respond(403, { error: 'Solo el propietario puede gestionar precios y tasas.' });

  try {
    if (request.method === 'GET') {
      const [rates, prices, syncSettings, history] = await Promise.all([
        listExchangeRates(config),
        listPriceOverrides(config),
        listSyncSettings(config),
        listSyncHistory(config)
      ]);
      return respond(200, {
        rates,
        prices,
        sync: syncSettings[0] ?? null,
        history
      });
    }

    const body = JSON.parse(await request.text()) as Record<string, unknown>;
    if (body.action === 'save_rates') {
      const rows = Array.isArray(body.rates) ? body.rates : [];
      const currencies = new Set(['ARS', 'VES', 'COP']);
      const valid = rows.every((row) => {
        if (!row || typeof row !== 'object') return false;
        const value = row as Record<string, unknown>;
        return currencies.has(String(value.currency)) && typeof value.rate === 'number' && value.rate > 0;
      });
      if (!valid || rows.length !== 3) return respond(400, { error: 'Debes indicar tasas válidas para ARS, VES y COP.' });
      await saveExchangeRates(config, rows.map((row) => {
        const value = row as Record<string, unknown>;
        return {
          currency: value.currency as 'ARS' | 'VES' | 'COP',
          rate: value.rate as number,
          updated_at: new Date().toISOString()
        };
      }));
      return respond(200, { ok: true, message: 'Tasas guardadas.' });
    }

    if (body.action === 'save_price') {
      const sku = typeof body.sku === 'string' ? body.sku.trim() : '';
      const mode = body.mode === 'manual' ? 'manual' : 'automatic';
      const manual = typeof body.manualUsdt === 'number' && body.manualUsdt > 0 ? body.manualUsdt : null;
      if (!sku || (mode === 'manual' && manual === null)) {
        return respond(400, { error: 'SKU y precio manual válidos son obligatorios.' });
      }
      await upsertPriceOverride(config, {
        sku,
        mode,
        manual_usdt: manual,
        sale_usdt: mode === 'manual' ? manual : null,
        is_active: body.isActive !== false,
        updated_at: new Date().toISOString()
      });
      return respond(200, { ok: true, message: 'Precio guardado.' });
    }

    if (body.action === 'save_sync') {
      const frequency = body.frequencyHours === null ? null : Number(body.frequencyHours);
      const allowed = [null, 1, 3, 6, 12, 24];
      const margin = Number(body.marginPercent);
      if (!allowed.includes(frequency) || !Number.isFinite(margin) || margin < 0 || margin > 500) {
        return respond(400, { error: 'Configuración de sincronización inválida.' });
      }
      await saveSyncSettings(config, {
        frequency_hours: frequency,
        margin_percent: margin,
        updated_at: new Date().toISOString()
      });
      return respond(200, { ok: true, message: 'Configuración de sincronización guardada.' });
    }

    if (body.action === 'sync_now') {
      const apiKey = env.CENTRALONE_API_KEY?.trim();
      if (!apiKey) return respond(503, { error: 'Falta configurar CENTRALONE_API_KEY.' });
      const settings = (await listSyncSettings(config))[0];
      if (!settings) return respond(503, { error: 'La configuración de sincronización no está disponible.' });
      const result = await runCentralOneSync(config, apiKey, settings);
      return respond(200, { ok: true, message: 'Sincronización completada.', result });
    }

    return respond(400, { error: 'Acción no reconocida.' });
  } catch (error) {
    return respond(500, { error: error instanceof Error ? error.message : 'No se pudo guardar.' });
  }
}
