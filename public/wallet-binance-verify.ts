export type VerifyBinanceDepositOutcome = {
  approved: boolean;
  pending: boolean;
  message: string;
};

export async function verifyBinanceDeposit(
  accessToken: string,
  depositCode: string,
  fetchImpl: typeof fetch = fetch
): Promise<VerifyBinanceDepositOutcome> {
  if (!accessToken) {
    return {
      approved: false,
      pending: false,
      message: 'Inicia sesión para verificar tu pago de Binance.'
    };
  }

  let response: Response;
  try {
    response = await fetchImpl('/.netlify/functions/verify-binance-deposit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({ depositCode })
    });
  } catch {
    return {
      approved: false,
      pending: false,
      message: 'No se pudo conectar con el servidor de verificación.'
    };
  }

  let payload: Record<string, unknown> = {};
  if (response.headers.get('content-type')?.includes('application/json')) {
    try {
      const parsed = await response.json();
      if (parsed && typeof parsed === 'object') payload = parsed as Record<string, unknown>;
    } catch {
      payload = {};
    }
  } else {
    return {
      approved: false,
      pending: false,
      message: 'La verificación requiere Netlify Dev o estar desplegada en Netlify.'
    };
  }

  const serverMessage =
    typeof payload.message === 'string' && payload.message.trim()
      ? payload.message.trim()
      : typeof payload.error === 'string' && payload.error.trim()
        ? payload.error.trim()
        : '';

  if (response.status === 200 && payload.status === 'aprobado') {
    return {
      approved: true,
      pending: false,
      message: serverMessage || 'Pago verificado y acreditado en tu saldo.'
    };
  }

  if (response.status === 202 && payload.status === 'pendiente') {
    return {
      approved: false,
      pending: true,
      message:
        serverMessage ||
        'Todavía no encontramos el pago en Binance Pay. Espera unos segundos y vuelve a intentar.'
    };
  }

  return {
    approved: false,
    pending: false,
    message: serverMessage || 'No se pudo verificar el depósito en este momento.'
  };
}
