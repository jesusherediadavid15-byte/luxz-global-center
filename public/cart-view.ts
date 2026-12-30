import type { StoreItemTuple } from './catalog-sync';
import { escapeHtml } from './html-escape';
import type { LiveRates } from './live-rates';
import {
  applyLocalPriceMargin,
  calculateLocalPrice,
  formatLocalPrice
} from './local-pricing';

export type { LiveRates } from './live-rates';

export type CartEntry = {
  gameId: string;
  game: string;
  item: StoreItemTuple;
  usd: string;
  ars: string;
  quantity: number;
};

export type LocalRateCode = 'VES' | 'COP';

export const MIN_CART_QUANTITY = 1;
export const MAX_CART_QUANTITY = 5;

export function normalizeCartQuantity(value: number): number {
  if (!Number.isFinite(value)) return MIN_CART_QUANTITY;
  return Math.min(MAX_CART_QUANTITY, Math.max(MIN_CART_QUANTITY, Math.trunc(value)));
}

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
  const amount = calculateLocalPrice(Number(usd), rate, code);
  return amount === null ? null : formatLocalPrice(amount, code);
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
  if (countEl) countEl.textContent = String(cart.reduce((sum, entry) => sum + entry.quantity, 0));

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
          `<span>${cart.reduce((sum, entry) => sum + entry.quantity, 0)} ${cart.reduce((sum, entry) => sum + entry.quantity, 0) === 1 ? 'producto' : 'productos'}</span>` +
          `<button type="button" class="text-btn clear-cart-btn" id="clearCartButton">Vaciar carrito</button>` +
          `</div>`
        : '';

    cartItemsEl.innerHTML = cart.length
      ? clearBar +
        cart
          .map((entry, index) => {
            const quantity = normalizeCartQuantity(entry.quantity);
            const unitArs = applyLocalPriceMargin(arsValue(entry.ars), 'ARS');
            const unitUsd = Number(entry.usd);
            const lineArs = unitArs * quantity;
            const lineUsd = unitUsd * quantity;
            const local =
              countryCode === 'AR'
                ? formatLocalPrice(lineArs, 'ARS')
                : countryCode === 'VE'
                  ? localEquivalent(lineUsd, 'VES', rates)
                  : localEquivalent(lineUsd, 'COP', rates);
            const primaryPrice =
              countryCode === 'AR'
                ? formatLocalPrice(lineArs, 'ARS')
                : `${lineUsd.toFixed(2)} USDT`;
            return (
              `<div class="cart-line">` +
              `<span>${escapeHtml(entry.game)} · ${escapeHtml(entry.item[0])}` +
              `<small class="cart-local">${quantity} × ${escapeHtml(entry.usd)} USDT${local ? ` · ${escapeHtml(local)}` : ''}</small></span>` +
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
    (sum, entry) =>
      sum +
      (countryCode === 'AR'
        ? applyLocalPriceMargin(arsValue(entry.ars), 'ARS') *
          normalizeCartQuantity(entry.quantity)
        : Number(entry.usd) * normalizeCartQuantity(entry.quantity)),
    0
  );
  const totalUsd = cart.reduce(
    (sum, entry) => sum + Number(entry.usd) * normalizeCartQuantity(entry.quantity),
    0
  );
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
        ? formatLocalPrice(total, 'ARS')
        : `${totalUsd.toFixed(2)} USDT${localTotal ? ` · ${localTotal}` : ''}`);
  }

  const checkoutCountry = document.getElementById('checkoutCountry') as HTMLSelectElement | null;
  if (checkoutCountry) checkoutCountry.value = countryCode;
  renderPaymentOptions(countryCode);
}
