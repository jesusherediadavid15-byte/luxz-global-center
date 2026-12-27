import type { StoreItemTuple } from './catalog-sync';
import { escapeHtml } from './html-escape';

export type CartEntry = {
  gameId: string;
  game: string;
  item: StoreItemTuple;
  usd: string;
  ars: string;
};

export type LiveRates = {
  ARS: number | null;
  VES: number | null;
  COP: number | null;
  updatedAt: string | null;
};

export type LocalRateCode = 'VES' | 'COP';

export function arsValue(value: string | null): number {
  return Number(String(value ?? '').replace(/\./g, ''));
}

export function localEquivalent(
  usd: string | number,
  code: LocalRateCode,
  rates: LiveRates
): string | null {
  const rate = rates[code];
  if (!rate) return null;
  const amount = Number(usd) * rate;
  return code === 'VES'
    ? `Bs. ${amount.toLocaleString('es-VE', { maximumFractionDigits: 2 })}`
    : `$ ${Math.round(amount).toLocaleString('es-CO')} COP`;
}

export function updateCheckoutPaymentBoxes(): void {
  const binanceBox = document.getElementById('checkoutBinanceBox');
  const mpBox = document.getElementById('checkoutMpBox');
  const gemsBox = document.getElementById('checkoutGemsBox');
  const pay = document.getElementById('payment') as HTMLSelectElement | null;
  const payBtn = document.getElementById('payWithWallet');
  const mpBtn = document.getElementById('payWithMercadoPago');
  const gemsBtn = document.getElementById('payWithGems');
  const copyBtn = document.getElementById('copyOrder');
  if (!pay) return;

  const isBinance = pay.value === 'Binance';
  const isWallet = pay.value === 'Saldo LGC (USDT)';
  const isMercadoPago = pay.value === 'Mercado Pago (transferencia manual)';
  const isGems = pay.value === 'Luxz Gemas (💎)';

  if (binanceBox) binanceBox.hidden = !isBinance;
  if (mpBox) mpBox.hidden = !isMercadoPago;
  if (gemsBox) gemsBox.hidden = !isGems;
  if (payBtn) payBtn.hidden = !isWallet;
  if (mpBtn) mpBtn.hidden = !isMercadoPago;
  if (gemsBtn) gemsBtn.hidden = !isGems;
  if (copyBtn) copyBtn.hidden = isWallet || isMercadoPago || isGems;
}

export function updateCheckoutBinanceBox(): void {
  updateCheckoutPaymentBoxes();
}

export function renderPaymentOptions(countryCode: string): void {
  const payment = document.getElementById('payment') as HTMLSelectElement | null;
  if (!payment) return;
  const previous = payment.value;
  const options =
    countryCode === 'AR'
      ? ['Saldo LGC (USDT)', 'Luxz Gemas (💎)', 'Binance', 'Mercado Pago (transferencia manual)']
      : ['Saldo LGC (USDT)', 'Luxz Gemas (💎)', 'Binance'];
  payment.innerHTML = options.map((opt) => `<option value="${opt}">${opt}</option>`).join('');
  payment.value = options.includes(previous) ? previous : 'Binance';
  updateCheckoutPaymentBoxes();
}

export function renderCartView(options: {
  cart: readonly CartEntry[];
  countryCode: string;
  rates: LiveRates;
  resetFeedback: boolean;
  onRemove: (index: number) => void;
  onClearCart?: () => void;
  onBrowseCatalog: () => void;
}): void {
  const { cart, countryCode, rates, resetFeedback, onRemove, onClearCart, onBrowseCatalog } =
    options;

  const countEl = document.getElementById('cartCount');
  if (countEl) countEl.textContent = String(cart.length);

  if (resetFeedback || !cart.length) {
    const status = document.getElementById('checkoutStatus');
    if (status) status.textContent = '';
    const fallback = document.getElementById('orderFallback') as HTMLTextAreaElement | null;
    if (fallback) {
      fallback.value = '';
      fallback.hidden = true;
    }
  }

  const cartItemsEl = document.getElementById('cartItems');
  if (cartItemsEl) {
    const clearBar =
      cart.length && onClearCart
        ? `<div class="cart-actions-bar">` +
          `<span>${cart.length} ${cart.length === 1 ? 'producto' : 'productos'}</span>` +
          `<button type="button" class="text-btn clear-cart-btn" id="clearCartButton">Vaciar carrito</button>` +
          `</div>`
        : '';

    cartItemsEl.innerHTML = cart.length
      ? clearBar +
        cart
          .map((entry, index) => {
            const local =
              countryCode === 'AR'
                ? `$${arsValue(entry.ars).toLocaleString('es-AR')} ARS`
                : countryCode === 'VE'
                  ? localEquivalent(entry.usd, 'VES', rates)
                  : localEquivalent(entry.usd, 'COP', rates);
            const primaryPrice =
              countryCode === 'AR'
                ? `$${arsValue(entry.ars).toLocaleString('es-AR')} ARS`
                : `${escapeHtml(entry.usd)} USDT`;
            return (
              `<div class="cart-line">` +
              `<span>${escapeHtml(entry.game)} · ${escapeHtml(entry.item[0])}` +
              `<small class="cart-local">${escapeHtml(entry.usd)} USDT${local ? ` · ${escapeHtml(local)}` : ''}</small></span>` +
              `<b>${primaryPrice}</b>` +
              `<button type="button" data-remove="${index}" aria-label="Quitar ${escapeHtml(entry.item[0])} de ${escapeHtml(entry.game)}">Quitar</button>` +
              `</div>`
            );
          })
          .join('')
      : '<p class="empty">Todavía no agregaste productos.</p>' +
        '<button class="secondary-btn empty-cart-action" id="emptyCartCatalog" type="button">Volver al catálogo</button>';

    cartItemsEl.querySelectorAll<HTMLButtonElement>('[data-remove]').forEach((button) => {
      button.onclick = () => onRemove(Number(button.dataset.remove ?? 0));
    });

    if (onClearCart) {
      document.getElementById('clearCartButton')?.addEventListener('click', onClearCart);
    }

    document.getElementById('emptyCartCatalog')?.addEventListener('click', onBrowseCatalog);
  }

  const total = cart.reduce(
    (sum, entry) => sum + (countryCode === 'AR' ? arsValue(entry.ars) : Number(entry.usd)),
    0
  );
  const totalUsd = cart.reduce((sum, entry) => sum + Number(entry.usd), 0);
  const localTotal =
    countryCode === 'VE'
      ? localEquivalent(totalUsd, 'VES', rates)
      : countryCode === 'CO'
        ? localEquivalent(totalUsd, 'COP', rates)
        : null;

  const totalEl = document.getElementById('total');
  if (totalEl) {
    totalEl.textContent =
      'Total: ' +
      (countryCode === 'AR'
        ? `$${total.toLocaleString('es-AR')} ARS`
        : `${totalUsd.toFixed(2)} USDT${localTotal ? ` · ${localTotal}` : ''}`);
  }

  const checkoutCountry = document.getElementById('checkoutCountry') as HTMLSelectElement | null;
  if (checkoutCountry) checkoutCountry.value = countryCode;
  renderPaymentOptions(countryCode);
}
