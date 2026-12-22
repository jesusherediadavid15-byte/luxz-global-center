import type { Handler } from '@netlify/functions';
import { getCachedCentralOneCoverage } from '../../src/server/centralone-coverage-service.ts';

function jsonResponse(statusCode: number, body: unknown, cacheControl = 'no-store') {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl
    },
    body: JSON.stringify(body)
  };
}

export const handler: Handler = async function (event) {
  if (event.httpMethod !== 'GET') {
    return jsonResponse(405, { error: 'Método no permitido' });
  }

  const apiKey = process.env.CENTRALONE_API_KEY;
  if (!apiKey) {
    return jsonResponse(503, { error: 'Falta configurar la API' });
  }

  try {
    const coverage = await getCachedCentralOneCoverage(apiKey);
    return jsonResponse(200, coverage, 'public, max-age=60');
  } catch {
    return jsonResponse(502, { error: 'No se pudo consultar la cobertura' });
  }
};
