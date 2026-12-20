import type { Handler } from '@netlify/functions';

export const handler: Handler = async function () {
  const apiKey = process.env.CENTRALONE_API_KEY;

  if (!apiKey) {
    return {
      statusCode: 503,
      body: JSON.stringify({ error: "Falta configurar la API" })
    };
  }

  try {
    const response = await fetch(
      "https://portal.centraloneglobal.com/api/v1/player/validate/coverage",
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json"
        }
      }
    );

    const data = await response.json();

    return {
      statusCode: response.ok ? 200 : response.status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=60"
      },
      body: JSON.stringify(data)
    };
  } catch (error) {
    return {
      statusCode: 502,
      body: JSON.stringify({ error: "No se pudo consultar la cobertura" })
    };
  }
};
