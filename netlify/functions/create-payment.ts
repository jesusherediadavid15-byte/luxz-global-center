// Mercado Pago Checkout Pro - plantilla segura para pruebas.
// Antes de habilitar: completar un catálogo de precios validado en el servidor.
// Nunca aceptar importes enviados por el navegador.
import type { Handler } from '@netlify/functions';

export const handler: Handler = async function () {
  return {
    statusCode: 503,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      error: 'Checkout todavía no habilitado',
      message: 'Falta configurar el catálogo de productos y validar precios en el servidor. No se realizó ningún cobro.'
    })
  };
};
