import type { SupabaseClient } from '@supabase/supabase-js';
import { bindBinanceQrImage, copyBinancePayId, copyTextWithFeedback } from './binance-pay-info';
import { createDepositCountdown } from './deposit-countdown';
import { clearFieldError, setFieldError } from './form-feedback';
import { escapeHtml as safe } from './html-escape';
import { createBinancePaymentPoller } from './wallet-binance-poller';
import { verifyBinanceDeposit } from './wallet-binance-verify';
import {
  loadWalletDeposits,
  WALLET_DEPOSITS_MISSING_CODES_MESSAGE
} from './wallet-deposits';

type WalletTransactionRow = {
  amount_usdt: number | string;
  transaction_type: string;
  description: string;
  created_at: string;
};

type CreatedDepositRow = {
  deposit_code?: string;
  expires_at?: string;
};

export type AccountWalletController = {
  loadWallet: () => Promise<void>;
  updateWalletMethods: () => void;
  stopWatchers: () => void;
  reset: () => void;
};

export function createAccountWalletController(deps: {
  getClient: () => SupabaseClient | null;
  hasUser: () => boolean;
  setMessage: (id: string, text: string) => void;
  onPaymentApproved: () => Promise<void>;
}): AccountWalletController {
  let activeDepositCode = '';

  const depositCountdown = createDepositCountdown({
    onTick: (state) => {
      const el = document.getElementById('walletCodeCountdown');
      if (!el) return;
      el.textContent = state.text;
      el.classList.toggle('expired', state.expired);
    },
    onExpire: () => {
      binancePoller.stop();
      deps.setMessage(
        'walletStatus',
        'El código venció. Si ya realizaste el envío antes del vencimiento, pulsa «Verificar pago Binance».'
      );
    }
  });

  const binancePoller = createBinancePaymentPoller({
    check: async (code) => {
      const client = deps.getClient();
      if (!client || !deps.hasUser()) {
        return {
          approved: false,
          pending: false,
          message: 'Inicia sesión para verificar tu pago.'
        };
      }
      const {
        data: { session }
      } = await client.auth.getSession();
      return verifyBinanceDeposit(session?.access_token ?? '', code);
    },
    onUpdate: async (_code, result) => {
      if (result.approved) {
        depositCountdown.stop();
        deps.setMessage('walletStatus', `✅ ${result.message}`);
        const verifyBtn = document.getElementById('verifyDepositButton');
        if (verifyBtn) verifyBtn.hidden = true;
        await Promise.all([loadWallet(), deps.onPaymentApproved()]);
      } else if (!result.pending) {
        deps.setMessage('walletStatus', result.message);
      }
    }
  });

  function stopWatchers(): void {
    binancePoller.stop();
    depositCountdown.stop();
  }

  function reset(): void {
    stopWatchers();
    activeDepositCode = '';
    const box = document.getElementById('walletCodeBox');
    if (box) box.hidden = true;
  }

  function setWalletInstructions(): void {
    const methodEl = document.getElementById('walletMethod') as HTMLSelectElement | null;
    const infoEl = document.getElementById('walletInstructions');
    if (!methodEl || !infoEl) return;
    infoEl.textContent =
      methodEl.value === 'Binance'
        ? 'Binance Pay · ID de destinatario: 1263548233. Envía el monto exacto en USDT e incluye el código LXZ que genere la solicitud en la nota del pago. Detectaremos tu pago automáticamente y te avisaremos aquí y en Avisos.'
        : 'Mercado Pago Argentina: los datos oficiales de transferencia y el procedimiento de comprobante se habilitarán cuando estén configurados. El código LXZ identifica tu solicitud, pero no confirma el pago.';
  }

  function updateWalletMethods(): void {
    const countryEl = document.getElementById('walletCountry') as HTMLSelectElement | null;
    const methodEl = document.getElementById('walletMethod') as HTMLSelectElement | null;
    if (!countryEl || !methodEl) return;
    methodEl.innerHTML =
      countryEl.value === 'AR'
        ? '<option>Binance</option><option>Mercado Pago</option>'
        : '<option>Binance</option>';
    setWalletInstructions();
  }

  async function loadWallet(): Promise<void> {
    const client = deps.getClient();
    const depositsEl = document.getElementById('depositsList');
    const historyEl = document.getElementById('walletHistory');
    const balanceEl = document.getElementById('walletBalance');
    if (!client || !depositsEl || !historyEl || !balanceEl) return;

    const { data: tx, error } = await client
      .from('wallet_transactions')
      .select('amount_usdt,transaction_type,description,created_at')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      balanceEl.textContent = '— USDT';
      historyEl.innerHTML = '<p>Comprueba que WALLET_MIGRATION.sql esté instalado en Supabase.</p>';
    } else {
      const txRows = (tx ?? []) as WalletTransactionRow[];
      const balance = txRows.reduce((sum, row) => sum + Number(row.amount_usdt), 0);
      balanceEl.textContent = `${balance.toFixed(2)} USDT`;
      historyEl.innerHTML = txRows.length
        ? txRows
            .map((row) => {
              const amount = Number(row.amount_usdt);
              return (
                `<div class="account-row"><b>${amount > 0 ? '+' : ''}${amount.toFixed(2)} USDT · ${safe(row.transaction_type)}</b>` +
                `<small>${safe(row.description)} · ${new Date(row.created_at).toLocaleString('es-AR')}</small></div>`
              );
            })
            .join('')
        : '<p>Sin movimientos todavía.</p>';
    }

    const depositsResult = await loadWalletDeposits(client);
    if (depositsResult.errorMessage) {
      depositsEl.innerHTML = `<p>${safe(depositsResult.errorMessage)}</p>`;
      return;
    }

    const migrationNotice = depositsResult.missingCodeColumns
      ? `<p>${safe(WALLET_DEPOSITS_MISSING_CODES_MESSAGE)}</p>`
      : '';

    const rows = depositsResult.deposits.length
      ? depositsResult.deposits
          .map((row) => {
            const canVerify =
              row.method === 'Binance' && row.status === 'pendiente' && Boolean(row.deposit_code);
            return (
              `<div class="account-row"><b>${Number(row.amount_usdt).toFixed(2)} USDT · ${safe(row.method)}</b>` +
              `<small>${safe(row.country)} · ${safe(row.status)}` +
              `${row.deposit_code ? ` · Código: ${safe(row.deposit_code)}` : ''}` +
              `${row.expires_at ? ` · Vence: ${new Date(row.expires_at).toLocaleString('es-AR')}` : ''}` +
              `${row.payment_reference ? ` · Ref.: ${safe(row.payment_reference)}` : ''}` +
              ` · ${new Date(row.created_at).toLocaleString('es-AR')}</small>` +
              `${canVerify ? `<button type="button" class="secondary-btn" data-verify-code="${safe(row.deposit_code)}">Verificar pago</button>` : ''}` +
              `</div>`
            );
          })
          .join('')
      : '<p>No tienes solicitudes de depósito.</p>';

    depositsEl.innerHTML = migrationNotice + rows;
  }

  async function handleVerifyDeposit(code: string, trigger?: HTMLButtonElement): Promise<void> {
    const client = deps.getClient();
    if (!client || !deps.hasUser()) {
      deps.setMessage('walletStatus', 'Inicia sesión para verificar tu depósito.');
      return;
    }
    if (!code) return;

    const originalLabel = trigger?.textContent ?? '';
    if (trigger) {
      trigger.disabled = true;
      trigger.textContent = 'Verificando…';
    }
    deps.setMessage('walletStatus', 'Consultando Binance Pay…');

    try {
      const {
        data: { session }
      } = await client.auth.getSession();
      const result = await verifyBinanceDeposit(session?.access_token ?? '', code);
      if (result.approved) {
        stopWatchers();
        deps.setMessage('walletStatus', `✅ ${result.message}`);
        const verifyBtn = document.getElementById('verifyDepositButton');
        if (verifyBtn) verifyBtn.hidden = true;
        await Promise.all([loadWallet(), deps.onPaymentApproved()]);
      } else {
        deps.setMessage('walletStatus', result.message);
        if (result.pending) binancePoller.start(code);
      }
    } finally {
      if (trigger) {
        trigger.disabled = false;
        trigger.textContent = originalLabel;
      }
    }
  }

  document.getElementById('copyDepositCode')?.addEventListener('click', (event) => {
    if (!activeDepositCode) return;
    void copyTextWithFeedback(activeDepositCode, event.currentTarget as HTMLButtonElement, {
      copiedLabel: 'Código copiado',
      defaultLabel: 'Copiar código',
      fallbackLabel: activeDepositCode
    });
  });

  bindBinanceQrImage(
    document.getElementById('walletBinanceQr') as HTMLImageElement | null,
    document.getElementById('walletBinanceQrFallback')
  );
  document.getElementById('copyWalletBinanceId')?.addEventListener('click', (event) => {
    void copyBinancePayId(event.currentTarget as HTMLButtonElement);
  });

  document.getElementById('verifyDepositButton')?.addEventListener('click', (event) => {
    void handleVerifyDeposit(activeDepositCode, event.currentTarget as HTMLButtonElement);
  });

  document.getElementById('depositsList')?.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) return;
    const code = target.dataset.verifyCode;
    if (code) void handleVerifyDeposit(code, target);
  });

  document.getElementById('walletCountry')?.addEventListener('change', updateWalletMethods);
  document.getElementById('walletMethod')?.addEventListener('change', setWalletInstructions);

  document.getElementById('requestDepositButton')?.addEventListener('click', async () => {
    const client = deps.getClient();
    if (!client || !deps.hasUser()) {
      deps.setMessage('walletStatus', 'Inicia sesión para solicitar una recarga.');
      return;
    }

    const amountInput = document.getElementById('walletAmount') as HTMLInputElement | null;
    if (!amountInput) return;
    clearFieldError(amountInput);
    const amount = Number(amountInput.value);
    if (!Number.isFinite(amount) || amount < 0.1) {
      setFieldError(amountInput, 'Introduce un monto de al menos 0.10 USDT.');
      return;
    }
    if (amount > 10000) {
      setFieldError(amountInput, 'El monto máximo permitido es 10.000 USDT.');
      return;
    }

    const countryEl = document.getElementById('walletCountry') as HTMLSelectElement | null;
    const methodEl = document.getElementById('walletMethod') as HTMLSelectElement | null;
    const selectedCountry = countryEl?.value ?? 'AR';
    const method = methodEl?.value ?? 'Binance';

    deps.setMessage('walletStatus', 'Generando tu código único…');
    const { data, error } = await client.rpc('create_wallet_deposit_with_code', {
      p_country: selectedCountry,
      p_method: method,
      p_amount_usdt: amount
    });
    if (error) {
      deps.setMessage(
        'walletStatus',
        `No se pudo generar el código. Primero debe instalarse WALLET_CODES_MIGRATION.sql en Supabase. ${error.message}`
      );
      return;
    }

    const created = (Array.isArray(data) ? data[0] : data) as CreatedDepositRow | null;
    if (!created?.deposit_code || !created.expires_at) {
      deps.setMessage(
        'walletStatus',
        'La solicitud se creó, pero no recibimos el código. Actualiza la página y revisa Mis depósitos.'
      );
      return;
    }

    const refEl = document.getElementById('walletReference') as HTMLInputElement | null;
    if (refEl) refEl.value = '';
    activeDepositCode = created.deposit_code;

    const codeValueEl = document.getElementById('walletCodeValue');
    if (codeValueEl) codeValueEl.textContent = created.deposit_code;
    const expiryEl = document.getElementById('walletCodeExpiry');
    if (expiryEl) {
      expiryEl.textContent = `Vence: ${new Date(created.expires_at).toLocaleString('es-AR')}`;
    }

    depositCountdown.start(created.expires_at);
    const isBinance = method === 'Binance';
    const verifyBtn = document.getElementById('verifyDepositButton');
    if (verifyBtn) verifyBtn.hidden = !isBinance;
    const binanceCard = document.getElementById('walletBinanceCard');
    if (binanceCard) binanceCard.hidden = !isBinance;
    const codeBox = document.getElementById('walletCodeBox');
    if (codeBox) codeBox.hidden = false;

    if (isBinance) {
      binancePoller.start(created.deposit_code);
      deps.setMessage(
        'walletStatus',
        'Código generado. Escanea el QR o envía el monto exacto al ID 1263548233 con este código en la nota. Esperando confirmación automática…'
      );
    } else {
      binancePoller.stop();
      deps.setMessage(
        'walletStatus',
        'Código generado. Tu depósito sigue pendiente: el saldo no se acredita automáticamente.'
      );
    }

    await loadWallet();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) binancePoller.pause();
    else binancePoller.resume();
  });

  return { loadWallet, updateWalletMethods, stopWatchers, reset };
}
