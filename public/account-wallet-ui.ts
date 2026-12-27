import type { SupabaseClient } from '@supabase/supabase-js';
import { bindBinanceQrImage, copyBinancePayId, copyTextWithFeedback } from './binance-pay-info';
import { createDepositCountdown } from './deposit-countdown';
import { clearFieldError, setFieldError } from './form-feedback';
import { escapeHtml as safe } from './html-escape';
import { createBinancePaymentPoller } from './wallet-binance-poller';
import { verifyBinanceDeposit } from './wallet-binance-verify';
import {
  DEFAULT_MERCADO_PAGO_PUBLIC_CONFIG,
  fetchMercadoPagoConfig,
  openSignedReceipt,
  renderMercadoPagoDetailsHtml,
  uploadDepositReceipt,
  validateReceiptFile,
  type MercadoPagoPublicConfig
} from './mercadopago-client';
import {
  loadWalletDepositReceipts,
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
  id?: string;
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
  let activeDepositId = '';
  let pendingListDepositId = '';
  let mpConfig: MercadoPagoPublicConfig = { ...DEFAULT_MERCADO_PAGO_PUBLIC_CONFIG };

  function renderWalletMpCard(): void {
    const detailsEl = document.getElementById('walletMpDetails');
    if (detailsEl) detailsEl.innerHTML = renderMercadoPagoDetailsHtml(mpConfig, 'wallet');
  }

  void fetchMercadoPagoConfig().then((cfg) => {
    mpConfig = cfg;
    renderWalletMpCard();
  });

  window.addEventListener('lgc:mp-config-updated', (event) => {
    if (event instanceof CustomEvent && event.detail) {
      mpConfig = event.detail as MercadoPagoPublicConfig;
      renderWalletMpCard();
    }
  });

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
    activeDepositId = '';
    pendingListDepositId = '';
    const box = document.getElementById('walletCodeBox');
    if (box) box.hidden = true;
    const mpReceiptBox = document.getElementById('walletMpReceiptBox');
    if (mpReceiptBox) mpReceiptBox.hidden = true;
  }

  function setWalletInstructions(): void {
    const methodEl = document.getElementById('walletMethod') as HTMLSelectElement | null;
    const infoEl = document.getElementById('walletInstructions');
    const mpCard = document.getElementById('walletMpCard');
    if (!methodEl || !infoEl) return;
    const isBinance = methodEl.value === 'Binance';
    infoEl.textContent = isBinance
      ? 'Binance Pay · ID de destinatario: 1263548233. Envía el monto exacto en USDT e incluye el código LXZ que genere la solicitud en la nota del pago. Detectaremos tu pago automáticamente y te avisaremos aquí y en Avisos.'
      : 'Mercado Pago Argentina: transfiere al CVU/Alias indicado abajo, genera tu código LXZ y sube la captura del comprobante. Un administrador verificará el pago manualmente.';
    if (mpCard) {
      mpCard.hidden = isBinance;
      if (!isBinance) renderWalletMpCard();
    }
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

    const [depositsResult, receiptMap] = await Promise.all([
      loadWalletDeposits(client),
      loadWalletDepositReceipts(client)
    ]);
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
            const receiptInfo = row.deposit_code ? receiptMap.get(row.deposit_code) : undefined;
            const depositId = row.id ?? receiptInfo?.id ?? '';
            const receiptPath = row.receipt_path ?? receiptInfo?.receipt_path ?? null;
            const canVerify =
              row.method === 'Binance' && row.status === 'pendiente' && Boolean(row.deposit_code);
            const isPendingMp = row.method === 'Mercado Pago' && row.status === 'pendiente';
            const mpStatusNote = isPendingMp
              ? receiptPath
                ? ' · Comprobante enviado'
                : ' · Falta subir comprobante'
              : '';
            const actions: string[] = [];
            if (canVerify) {
              actions.push(
                `<button type="button" class="secondary-btn" data-verify-code="${safe(row.deposit_code)}">Verificar pago</button>`
              );
            }
            if (receiptPath) {
              actions.push(
                `<button type="button" class="secondary-btn" data-view-receipt="${safe(receiptPath)}">Ver comprobante</button>`
              );
            } else if (isPendingMp && depositId) {
              actions.push(
                `<button type="button" class="secondary-btn" data-upload-receipt-id="${safe(depositId)}">Subir comprobante</button>`
              );
            }
            return (
              `<div class="account-row"><b>${Number(row.amount_usdt).toFixed(2)} USDT · ${safe(row.method)}</b>` +
              `<small>${safe(row.country)} · ${safe(row.status)}${mpStatusNote}` +
              `${row.deposit_code ? ` · Código: ${safe(row.deposit_code)}` : ''}` +
              `${row.expires_at ? ` · Vence: ${new Date(row.expires_at).toLocaleString('es-AR')}` : ''}` +
              `${row.payment_reference ? ` · Ref.: ${safe(row.payment_reference)}` : ''}` +
              ` · ${new Date(row.created_at).toLocaleString('es-AR')}</small>` +
              `${actions.length ? `<div class="admin-row-actions">${actions.join('')}</div>` : ''}` +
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

  document.getElementById('walletMpCard')?.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) return;
    const text = target.dataset.mpCopy;
    const label = target.dataset.mpLabel ?? 'dato';
    if (!text) return;
    void copyTextWithFeedback(text, target, {
      copiedLabel: `${label} copiado`,
      defaultLabel: `Copiar ${label}`,
      fallbackLabel: text
    });
  });

  async function handleDepositReceiptUpload(
    depositId: string,
    file: File,
    button?: HTMLButtonElement | null
  ): Promise<void> {
    const validationErr = validateReceiptFile(file);
    if (validationErr) {
      deps.setMessage('walletStatus', validationErr);
      return;
    }
    const client = deps.getClient();
    if (!client || !deps.hasUser()) {
      deps.setMessage('walletStatus', 'Inicia sesión para subir tu comprobante.');
      return;
    }
    const original = button?.textContent ?? 'Subir comprobante';
    if (button) {
      button.disabled = true;
      button.textContent = 'Subiendo…';
    }
    deps.setMessage('walletStatus', 'Subiendo comprobante de Mercado Pago…');
    try {
      const {
        data: { session }
      } = await client.auth.getSession();
      const res = await uploadDepositReceipt(session?.access_token ?? '', { depositId, file });
      deps.setMessage('walletStatus', res.ok ? `✅ ${res.message}` : res.message);
      if (res.ok) {
        const box = document.getElementById('walletMpReceiptBox');
        if (box) box.hidden = true;
        const input = document.getElementById('walletMpReceiptFile') as HTMLInputElement | null;
        if (input) input.value = '';
        await loadWallet();
      }
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = original;
      }
    }
  }

  document.getElementById('walletUploadMpReceipt')?.addEventListener('click', (event) => {
    const input = document.getElementById('walletMpReceiptFile') as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!activeDepositId) {
      deps.setMessage('walletStatus', 'Primero genera una solicitud de depósito de Mercado Pago.');
      return;
    }
    if (!file) {
      deps.setMessage('walletStatus', 'Selecciona la captura del comprobante.');
      return;
    }
    void handleDepositReceiptUpload(
      activeDepositId,
      file,
      event.currentTarget as HTMLButtonElement
    );
  });

  document.getElementById('walletListReceiptFile')?.addEventListener('change', (event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    const targetId = pendingListDepositId;
    input.value = '';
    pendingListDepositId = '';
    if (file && targetId) {
      void handleDepositReceiptUpload(targetId, file);
    }
  });

  document.getElementById('depositsList')?.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) return;
    const code = target.dataset.verifyCode;
    if (code) {
      void handleVerifyDeposit(code, target);
      return;
    }
    const receiptPath = target.dataset.viewReceipt;
    if (receiptPath) {
      void (async () => {
        const client = deps.getClient();
        if (!client) return;
        const {
          data: { session }
        } = await client.auth.getSession();
        await openSignedReceipt(session?.access_token ?? '', receiptPath, (msg) =>
          deps.setMessage('walletStatus', msg)
        );
      })();
      return;
    }
    const uploadId = target.dataset.uploadReceiptId;
    if (uploadId) {
      pendingListDepositId = uploadId;
      const listInput = document.getElementById('walletListReceiptFile') as HTMLInputElement | null;
      listInput?.click();
    }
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
    activeDepositId = typeof created.id === 'string' ? created.id : '';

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
    const mpReceiptBox = document.getElementById('walletMpReceiptBox');
    if (mpReceiptBox) mpReceiptBox.hidden = isBinance;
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
      renderWalletMpCard();
      deps.setMessage(
        'walletStatus',
        'Código generado. Realiza la transferencia en Mercado Pago y sube la captura del comprobante abajo.'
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
