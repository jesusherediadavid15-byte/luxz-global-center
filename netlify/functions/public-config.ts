// Expone únicamente valores públicos de Supabase. Nunca incluir service_role aquí.
import type { Handler } from '@netlify/functions';

export const handler: Handler = async () => {
  const url = process.env.SUPABASE_URL || '';
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || '';
  if (!url || !key) return { statusCode: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify({ error: 'Falta configurar Supabase en Netlify.' }) };
  return { statusCode: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify({ url, key }) };
};
