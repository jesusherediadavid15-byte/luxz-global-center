export type WalletPurchaseItemInput = {
  sku: string;
  playerData: Record<string, string>;
};

export type WalletPurchaseOutcome = {
  ok: boolean;
  requiresAuth: boolean;
  message: string;
  totalUsdt?: number;
  balanceAfter?: number;
};

export function createPurchaseIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `lgc_${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 12);
  return `lgc_${Date.now()}_${rand}`;
}

export async function submitWalletPurchase(
  accessToken: string,
  payload: {
    idempotencyKey: string;
    items: WalletPurchaseItemInput[];
  },
  fetchImpl: typeof fetch = fetch
): Promise<WalletPurchaseOutcome> {
  if (!accessToken) {
    return {
      ok: false,
      requiresAuth: true,
      message: 'Inicia sesión en Mi cuenta para pagar con tu saldo LGC.'
    };
  }

  let response: Response;
  try {
    response = await fetchImpl('/.netlify/functions/create-payment', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify(payload)
    });
  } catch {
    return {
      ok: false,
      requiresAuth: false,
      message: 'No se pudo conectar con el servidor de pagos.'
    };
  }

  if (!response.headers.get('content-type')?.includes('application/json')) {
    return {
      ok: false,
      requiresAuth: false,
      message: 'El pago con saldo requiere Netlify Dev o estar desplegado en Netlify.'
    };
  }

  let body: Record<string, unknown> = {};
  try {
    const parsed = await response.json();
    if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>;
  } catch {
    body = {};
  }

  const message =
    typeof body.message === 'string' && body.message.trim()
      ? body.message.trim()
      : typeof body.error === 'string' && body.error.trim()
        ? body.error.trim()
        : '';

  if (response.ok && body.status === 'pago_verificado') {
    return {
      ok: true,
      requiresAuth: false,
      message: message || 'Compra confirmada y descontada de tu saldo LGC.',
      totalUsdt: typeof body.totalUsdt === 'number' ? body.totalUsdt : undefined,
      balanceAfter: typeof body.balanceAfter === 'number' ? body.balanceAfter : undefined
    };
  }

  return {
    ok: false,
    requiresAuth: response.status === 401,
    message: message || 'No se pudo procesar el pago con saldo.'
  };
}
