import { API_ENDPOINTS } from './api-endpoints';
import { bindBinanceQrImage, copyBinancePayId, copyTextWithFeedback } from './binance-pay-info';
import {
  formatBonusGemsLabel,
  stripLegacyBonoSuffix,
  submitGemsRedemption
} from './gems-client';
import {
  DEFAULT_MERCADO_PAGO_PUBLIC_CONFIG,
  fetchMercadoPagoConfig,
  renderMercadoPagoDetailsHtml,
  submitMercadoPagoOrder,
  validateReceiptFile,
  type MercadoPagoPublicConfig
} from './mercadopago-client';
import { INITIAL_GAMES } from './catalog-data';
import { initThemeToggle } from './theme-toggle';
import { applySiteTheme, loadAndApplySiteTheme, normalizeSiteThemePayload } from './site-theme';
import { escapeHtml } from './html-escape';
import {
  getAccountAccessToken,
  getCurrentAccountUserId,
  refreshAccountData,
  requestAccountLogin,
  subscribeAccountSession
} from './account-session';
import {
  loadUserCart,
  resolveCartEntry,
  saveUserCart,
  type SavedCartItemRef
} from './cart-storage';
import {
  createPurchaseIdempotencyKey,
  submitWalletPurchase,
  type WalletPurchaseItemInput
} from './wallet-purchase';
import {
  applyLiveCatalog,
  isValidLiveCatalogPayload,
  makeItemKey,
  syncCartItemPrices,
  type LiveCatalogItem,
  type StoreGame
} from './catalog-sync';
import {
  arsValue,
  localEquivalent,
  normalizeCartQuantity,
  renderCartView,
  updateCheckoutBinanceBox,
  type CartEntry,
  type LiveRates,
  type LocalRateCode
} from './cart-view';
import {
  buildOrderSummaryText,
  collectValidatedPlayerValues,
  renderPlayerFields
} from './checkout-ui';
import { getRequiredCheckoutFields } from './checkout-validation';
import { clearFieldError } from './form-feedback';
import { closePanel, openPanel } from './ui-panel';

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

let active = 'ff';
let cart: CartEntry[] = [];
let currentUserId: string | null = getCurrentAccountUserId();
let pendingCartItem: SavedCartItemRef | null = null;
let liveRates: LiveRates = { ARS: null, VES: null, COP: null, updatedAt: null };
const checkoutFieldValues = new Map<string, string>();
let catalogGames: StoreGame[] = INITIAL_GAMES;
let outOfStockKeys = new Set<string>();
let skuByKey = new Map<string, string>();
let bonusGemsByKey = new Map<string, number>();
let redeemGemsByKey = new Map<string, number>();
let pendingIdempotencyKey: string | null = null;
const productQuantities = new Map<string, number>();
let pendingBuyItem: SavedCartItemRef | null = null;

function persistCurrentCart(): void {
  if (!currentUserId) return;
  saveUserCart(currentUserId, cart);
}

function syncCartButtonVisibility(): void {
  const cartButton = document.getElementById('cartOpen');
  if (cartButton) cartButton.hidden = !currentUserId;
}

function flashAddedFeedback(button: HTMLButtonElement): void {
  button.textContent = 'Agregado ✓';
  button.classList.add('added');
  setTimeout(() => {
    if (!button.isConnected) return;
    button.textContent = 'Enviar al carrito';
    button.classList.remove('added');
  }, 1100);
}

function handleAddProductClick(
  game: StoreGame,
  index: number,
  button: HTMLButtonElement
): void {
  const item = game.items[index];
  if (!item || !item[1] || !item[2] || outOfStockKeys.has(makeItemKey(game.id, item[0]))) return;

  if (!currentUserId) {
    pendingCartItem = {
      gameId: game.id,
      name: item[0],
      quantity: getProductQuantity(game.id, item[0])
    };
    requestAccountLogin('Inicia sesión para agregar productos al carrito.');
    return;
  }

  addCartEntry(game, item, getProductQuantity(game.id, item[0]));
  persistCurrentCart();
  resetPurchaseAttempt();
  renderCart();
  flashAddedFeedback(button);
}

function getProductQuantity(gameId: string, itemName: string): number {
  return normalizeCartQuantity(productQuantities.get(makeItemKey(gameId, itemName)) ?? 1);
}

function addCartEntry(game: StoreGame, item: StoreGame['items'][number], quantity: number): boolean {
  if (!item[1] || !item[2]) return false;
  const normalizedQuantity = normalizeCartQuantity(quantity);
  const existing = cart.find(
    (entry) => entry.gameId === game.id && entry.item[0] === item[0]
  );
  const currentCount = cart.reduce((sum, entry) => sum + entry.quantity, 0);
  const addedCount = existing
    ? normalizedQuantity
    : normalizedQuantity;
  if (currentCount + addedCount > 20) {
    $<HTMLElement>('#checkoutStatus').textContent =
      'El checkout admite hasta 20 unidades por pedido. Reduce la cantidad antes de continuar.';
    return false;
  }
  if (existing) {
    existing.quantity = normalizeCartQuantity(existing.quantity + normalizedQuantity);
  } else {
    cart.push({
      gameId: game.id,
      game: game.name,
      item,
      usd: item[1],
      ars: item[2],
      quantity: normalizedQuantity
    });
  }
  return true;
}

function handleBuyProductClick(game: StoreGame, index: number): void {
  const item = game.items[index];
  if (!item || !item[1] || !item[2] || outOfStockKeys.has(makeItemKey(game.id, item[0]))) return;
  const quantity = getProductQuantity(game.id, item[0]);

  if (!currentUserId) {
    pendingBuyItem = { gameId: game.id, name: item[0], quantity };
    requestAccountLogin('Inicia sesión para comprar este producto.');
    return;
  }

  if (!addCartEntry(game, item, quantity)) return;
  persistCurrentCart();
  resetPurchaseAttempt();
  renderCart();
  closePanel();
  openCart($('#cartOpen'));
}

function handleAccountSessionChange(userId: string | null): void {
  currentUserId = userId;
  syncCartButtonVisibility();

  if (!userId) {
    cart = [];
    resetPurchaseAttempt();
    if (!$('#drawer').hidden) closeCart();
    renderCart();
    return;
  }

  cart = loadUserCart(userId, catalogGames, outOfStockKeys);
  resetPurchaseAttempt();

  if (pendingCartItem) {
    const entry = resolveCartEntry(pendingCartItem, catalogGames, outOfStockKeys);
    pendingCartItem = null;
    if (entry) {
      cart.push(entry);
      persistCurrentCart();
      renderCart();
      closePanel();
      openCart($('#cartOpen'));
      return;
    }
  }

  if (pendingBuyItem) {
    const entry = resolveCartEntry(pendingBuyItem, catalogGames, outOfStockKeys);
    pendingBuyItem = null;
    if (entry) {
      const currentCount = cart.reduce((sum, item) => sum + item.quantity, 0);
      if (currentCount + entry.quantity > 20) {
        renderCart();
        $<HTMLElement>('#checkoutStatus').textContent =
          'El checkout admite hasta 20 unidades por pedido. Reduce la cantidad antes de continuar.';
        return;
      }
      const existing = cart.find(
        (item) => item.gameId === entry.gameId && item.item[0] === entry.item[0]
      );
      if (existing) existing.quantity = normalizeCartQuantity(existing.quantity + entry.quantity);
      else cart.push(entry);
      persistCurrentCart();
      renderCart();
      closePanel();
      openCart($('#cartOpen'));
      return;
    }
  }

  renderCart();
}

function resetPurchaseAttempt(): void {
  pendingIdempotencyKey = null;
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector(selector) as T;

const country = $<HTMLSelectElement>('#country');
const grid = $<HTMLElement>('#productGrid');
const gallery = $<HTMLElement>('#gameGallery');
const catalogView = $<HTMLElement>('#gameCatalogView');

function rebuildArsPrices(): void {
  if (!liveRates.ARS) return;
  const liveItems: LiveCatalogItem[] = skuByKey.size
    ? catalogGames.flatMap((game) =>
        game.items
          .filter((tuple): tuple is [string, string, string | null, string?] => Boolean(tuple[1]))
          .map((tuple) => {
            const key = makeItemKey(game.id, tuple[0]);
            return {
              sku: skuByKey.get(key),
              gameId: game.id,
              name: tuple[0],
              priceUsdt: Number(tuple[1]),
              inStock: !outOfStockKeys.has(key)
            };
          })
      )
    : [];
  catalogGames = applyLiveCatalog(INITIAL_GAMES, { items: liveItems }, liveRates.ARS).games;
  cart = syncCartItemPrices(cart, catalogGames);
}

async function refreshRates(): Promise<void> {
  try {
    const response = await fetch(API_ENDPOINTS.exchangeRates, { cache: 'no-store' });
    if (!response.ok) throw new Error('Cotización temporalmente no disponible');
    const data = (await response.json()) as {
      rates?: Partial<Record<'ARS' | 'VES' | 'COP', number | null>>;
      updatedAt?: string;
    };
    liveRates = { ...liveRates, ...data.rates, updatedAt: data.updatedAt ?? null };
    rebuildArsPrices();
    if (!catalogView.hidden) renderProducts();
    renderCart(false);

    const note = $('#rateStatus');
    if (note && data.updatedAt) {
      const updated = new Date(data.updatedAt);
      note.textContent = `Referencia Binance P2P · actualizada ${updated.toLocaleTimeString(
        'es-AR',
        { hour: '2-digit', minute: '2-digit' }
      )}`;
    }
  } catch {
    const note = $('#rateStatus');
    if (note) note.textContent = 'No se pudo consultar Binance ahora. Se mostrará solo el precio en USDT.';
  }
}

async function refreshCatalog(): Promise<void> {
  try {
    const response = await fetch(API_ENDPOINTS.centralOneCatalog, { cache: 'no-store' });
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return;
    const data: unknown = await response.json();
    if (!isValidLiveCatalogPayload(data)) return;

    const applied = applyLiveCatalog(INITIAL_GAMES, data, liveRates.ARS ?? undefined);
    catalogGames = applied.games;
    outOfStockKeys = applied.outOfStockKeys;
    skuByKey = applied.skuByKey;
    bonusGemsByKey = applied.bonusGemsByKey;
    redeemGemsByKey = applied.redeemGemsByKey;
    cart = syncCartItemPrices(cart, catalogGames);
    if (catalogView.hidden) renderGames($<HTMLInputElement>('#gameSearch').value);
    else renderProducts();
    renderCart(false);
  } catch {
    // Keep existing snapshot when catalog endpoint is unavailable.
  }
}

function renderGames(filter = ''): void {
  const query = filter.trim().toLocaleLowerCase('es');
  const matches = catalogGames.filter((game) => game.name.toLocaleLowerCase('es').includes(query));
  gallery.innerHTML = matches.length
    ? matches
        .map(
          (game) =>
            `<button class="game-card" data-id="${escapeHtml(game.id)}" aria-label="Abrir catálogo de ${escapeHtml(game.name)}" type="button">` +
            `<span class="game-image"><img src="${escapeHtml(game.logo)}" alt="" width="160" height="160" loading="lazy"></span>` +
            `<span class="game-card-name">${escapeHtml(game.name)}</span>` +
            `</button>`
        )
        .join('')
    : '<p class="no-games">No encontramos ese juego.</p>';

  gallery.querySelectorAll<HTMLButtonElement>('.game-card').forEach((button) => {
    button.onclick = () => openGame(button.dataset.id ?? '');
  });
}

function scrollToElement(element: HTMLElement, block: ScrollLogicalPosition = 'start'): void {
  element.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block
  });
}

function openGame(id: string): void {
  active = id;
  const game = catalogGames.find((entry) => entry.id === active);
  if (!game) return;
  gallery.hidden = true;
  $('.game-search').hidden = true;
  catalogView.hidden = false;
  $('#gameTitle').textContent = game.name;
  $('#gameSubtitle').textContent = game.subtitle;
  const logo = $<HTMLImageElement>('#selectedGameLogo');
  logo.src = game.logo;
  logo.alt = game.name;
  renderProducts();
  scrollToElement(catalogView);
  $('#gameTitle').focus();
}

function showGames(): void {
  catalogView.hidden = true;
  gallery.hidden = false;
  $('.game-search').hidden = false;
  renderGames($<HTMLInputElement>('#gameSearch').value);
  scrollToElement($('#juegos'));
  $<HTMLInputElement>('#gameSearch').focus();
}

function renderProducts(): void {
  const game = catalogGames.find((entry) => entry.id === active);
  if (!game) return;

  $('#currencyNote').textContent =
    country.value === 'AR'
      ? 'Precios en USDT y ARS'
      : country.value === 'VE'
        ? 'USDT + equivalente en bolívares'
        : 'USDT + equivalente en pesos colombianos';

  const rateCode: LocalRateCode | null =
    country.value === 'VE' ? 'VES' : country.value === 'CO' ? 'COP' : null;

  $('#rateStatus').textContent =
    country.value === 'AR'
      ? liveRates.ARS
        ? `Referencia Binance P2P: 1 USDT = ${Math.round(liveRates.ARS).toLocaleString('es-AR')} ARS`
        : 'Tasa ARS de referencia: 1 USDT = 1.740 ARS'
      : rateCode && liveRates[rateCode]
        ? 'Referencia Binance P2P activa'
        : 'Consultando tasa Binance P2P…';

  const groups =
    game.id === 'ff'
      ? ['Diamantes', 'Pases · Próximamente', 'Tarjetas', 'Subida de nivel']
      : game.id === 'pubg'
        ? ['UC', 'Prime']
        : [...new Set(game.items.map((item) => item[3] ?? game.name))];

  grid.innerHTML = groups
    .map((group) => {
      const rows = game.items
        .map((item, index) => ({ p: item, i: index }))
        .filter(({ p }) =>
          game.id === 'pubg'
            ? group === 'UC'
              ? p[0].includes('UC')
              : p[0].includes('Prime')
            : game.id === 'ff'
              ? p[3] === group
              : (p[3] ?? game.name) === group
        );
      if (!rows.length) return '';

      const title =
        group === 'Subida de nivel'
          ? 'PAQUETES DE NIVEL'
          : group === 'Pases · Próximamente'
            ? 'PASES'
            : group.toUpperCase();
      const warning =
        game.id === 'ff' && group === 'Subida de nivel'
          ? '<p class="level-warning"><b>IMPORTANTE:</b> Debes tener el pase de nivel correspondiente para poder realizar la compra. Si no tienes el pase de nivel, la compra no podrá completarse y el saldo utilizado será devuelto a tu saldo de cuenta.</p>'
          : '';

      const cards = rows
        .map(({ p, i }) => {
          const unavailable = !p[1] || !p[2];
          const outOfStock = !unavailable && outOfStockKeys.has(makeItemKey(game.id, p[0]));
          const local = unavailable
            ? ''
            : country.value === 'AR'
              ? `$${arsValue(p[2]).toLocaleString('es-AR')} ARS`
              : rateCode && p[1]
                ? localEquivalent(p[1], rateCode, liveRates)
                : null;
          const sublabel = unavailable
            ? 'Próximamente'
            : outOfStock
              ? 'Sin stock'
              : local ?? (country.value === 'AR' ? '' : 'Equivalente local no disponible');
          const buttonLabel = unavailable
            ? 'Próximamente'
            : outOfStock
              ? 'Sin stock'
              : 'Enviar al carrito';
          const itemKey = makeItemKey(game.id, p[0]);
          const bonusGems = bonusGemsByKey.get(itemKey) ?? 0;
          const bonusLabel = formatBonusGemsLabel(bonusGems);
          const redeemCost = !unavailable && !outOfStock ? redeemGemsByKey.get(itemKey) ?? 0 : 0;
          const cleanName = stripLegacyBonoSuffix(p[0]);
          const nameHtml = bonusLabel
            ? `${escapeHtml(cleanName)} <span class="gem-bonus-tag">${escapeHtml(bonusLabel)}</span>`
            : escapeHtml(cleanName);
          const redeemHtml =
            redeemCost > 0
              ? `<div class="gem-redeem-tag">💎 ${redeemCost.toLocaleString('es-AR')} Luxz Gemas</div>`
              : '';
          const priceLabel = unavailable ? 'Precio por configurar' : `${escapeHtml(p[1])} USDT`;
          const quantity = getProductQuantity(game.id, p[0]);
          const subtotalUsdt = unavailable ? 0 : Number(p[1]) * quantity;
          const subtotalLabel = unavailable
            ? ''
            : country.value === 'AR'
              ? `$${(arsValue(p[2]) * quantity).toLocaleString('es-AR')} ARS`
              : rateCode
                ? localEquivalent(subtotalUsdt, rateCode, liveRates)
                : `${subtotalUsdt.toFixed(2)} USDT`;

          return (
            `<article class="product">` +
            `<div class="product-quantity" aria-label="Cantidad de ${escapeHtml(cleanName)}">` +
            `<button type="button" data-quantity-action="decrease" data-i="${i}" ${unavailable || outOfStock || quantity <= 1 ? 'disabled' : ''} aria-label="Disminuir cantidad de ${escapeHtml(cleanName)}">−</button>` +
            `<span aria-live="polite">${quantity}</span>` +
            `<button type="button" data-quantity-action="increase" data-i="${i}" ${unavailable || outOfStock || quantity >= 5 ? 'disabled' : ''} aria-label="Aumentar cantidad de ${escapeHtml(cleanName)}">+</button>` +
            `</div>` +
            `<div><div class="product-name">${nameHtml}</div>` +
            `<div class="product-type">${escapeHtml(p[3] ?? game.name)}</div>${redeemHtml}</div>` +
            `<div class="product-bottom">` +
            `<div class="price">${priceLabel}<small>${escapeHtml(sublabel)}</small><strong class="product-subtotal">Subtotal: ${escapeHtml(subtotalLabel)}</strong></div>` +
            `<div class="product-actions">` +
            `<button class="add" data-i="${i}" ${unavailable || outOfStock ? 'disabled' : ''}>${buttonLabel}</button>` +
            `<button class="buy" data-buy-i="${i}" ${unavailable || outOfStock ? 'disabled' : ''}>Comprar</button>` +
            `</div>` +
            `</div></article>`
          );
        })
        .join('');

      return `<section class="catalog-group"><h4 class="catalog-group-title">${escapeHtml(title)}</h4>${warning}<div class="product-grid">${cards}</div></section>`;
    })
    .join('');

  grid.querySelectorAll<HTMLButtonElement>('[data-quantity-action]').forEach((button) => {
    button.onclick = () => {
      const itemIndex = Number(button.dataset.i ?? 0);
      const item = game.items[itemIndex];
      if (!item) return;
      const key = makeItemKey(game.id, item[0]);
      const current = getProductQuantity(game.id, item[0]);
      const next =
        button.dataset.quantityAction === 'increase'
          ? normalizeCartQuantity(current + 1)
          : normalizeCartQuantity(current - 1);
      productQuantities.set(key, next);
      renderProducts();
    };
  });

  grid.querySelectorAll<HTMLButtonElement>('.add:not(:disabled)').forEach((button) => {
    button.onclick = () => handleAddProductClick(game, Number(button.dataset.i ?? 0), button);
  });

  grid.querySelectorAll<HTMLButtonElement>('.buy:not(:disabled)').forEach((button) => {
    button.onclick = () => handleBuyProductClick(game, Number(button.dataset.buyI ?? 0));
  });
}

function openCart(
  trigger: HTMLElement = document.activeElement instanceof HTMLElement
    ? document.activeElement
    : $('#cartOpen')
): void {
  if (!currentUserId) {
    requestAccountLogin('Inicia sesión para ver tu carrito.');
    return;
  }
  openPanel($('#drawer'), $('#backdrop'), trigger);
}

function closeCart(): void {
  closePanel();
}

function renderCart(resetFeedback = true): void {
  renderCartView({
    cart,
    countryCode: country.value,
    rates: liveRates,
    resetFeedback,
    onRemove: (index) => {
      cart.splice(index, 1);
      persistCurrentCart();
      resetPurchaseAttempt();
      renderCart();
    },
    onClearCart: () => {
      cart = [];
      persistCurrentCart();
      resetPurchaseAttempt();
      renderCart();
    },
    onBrowseCatalog: () => {
      closeCart();
      showGames();
    }
  });
  renderPlayerFields($('#playerFields'), cart, checkoutFieldValues);
  renderCheckoutGemsSummary();
}

function renderCheckoutGemsSummary(): void {
  const summaryEl = document.getElementById('checkoutGemsSummary');
  if (!summaryEl) return;
  if (!cart.length) {
    summaryEl.textContent = 'Agrega productos al carrito para calcular las gemas necesarias.';
    return;
  }
  let totalGems = 0;
  const unavailableNames: string[] = [];
  for (const entry of cart) {
    const gameId = entry.gameId || catalogGames.find((g) => g.name === entry.game)?.id || '';
    const cost = redeemGemsByKey.get(makeItemKey(gameId, entry.item[0])) ?? 0;
    if (cost <= 0) unavailableNames.push(`${entry.game} · ${stripLegacyBonoSuffix(entry.item[0])}`);
    else totalGems += cost * entry.quantity;
  }
  if (unavailableNames.length > 0) {
    summaryEl.textContent = `No canjeable con gemas: ${unavailableNames.join(', ')}.`;
  } else {
    summaryEl.textContent = `Costo total del canje: 💎 ${totalGems.toLocaleString('es-AR')} Luxz Gemas (los canjes no generan gemas de bono).`;
  }
}

function handlePlayerFieldEvent(event: Event): void {
  if (!(event.target instanceof HTMLElement)) return;
  clearFieldError(event.target);
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) {
    checkoutFieldValues.set(
      event.target.id,
      event.target instanceof HTMLInputElement && event.target.type === 'checkbox'
        ? String(event.target.checked)
        : event.target.value
    );
  }
}

$('#playerFields').addEventListener('input', handlePlayerFieldEvent);
$('#playerFields').addEventListener('change', handlePlayerFieldEvent);

document.getElementById('payWithGems')?.addEventListener('click', async () => {
  const status = $<HTMLElement>('#checkoutStatus');
  const button = document.getElementById('payWithGems') as HTMLButtonElement | null;
  status.textContent = '';

  if (!cart.length) {
    status.textContent = 'Agrega al menos un producto y vuelve a intentarlo.';
    return;
  }

  const values = collectValidatedPlayerValues(cart, $('#playerFields'), status);
  if (!values) return;

  const accessToken = await getAccountAccessToken();
  if (!accessToken) {
    status.textContent = 'Inicia sesión en Mi cuenta para canjear Luxz Gemas.';
    return;
  }

  if (!skuByKey.size) await refreshCatalog();

  const items: WalletPurchaseItemInput[] = [];
  for (const entry of cart) {
    const gameId = entry.gameId || catalogGames.find((g) => g.name === entry.game)?.id || '';
    const key = makeItemKey(gameId, entry.item[0]);
    const sku = skuByKey.get(key);
    if (!sku) {
      status.textContent = `No se pudo resolver el SKU de ${entry.game} · ${entry.item[0]}. Intenta recargar la página.`;
      return;
    }
    const cost = redeemGemsByKey.get(key) ?? 0;
    if (cost <= 0) {
      status.textContent = `${entry.game} · ${stripLegacyBonoSuffix(entry.item[0])} no está habilitado para canje con gemas.`;
      return;
    }
    const playerData: Record<string, string> = {};
    for (const field of getRequiredCheckoutFields([entry.game])) {
      playerData[field.id] = values.get(field.id) ?? '';
    }
    for (let unit = 0; unit < entry.quantity; unit += 1) {
      items.push({ sku, playerData });
    }
  }

  if (items.length > 20) {
    status.textContent = 'El checkout admite hasta 20 unidades por pedido. Reduce la cantidad antes de continuar.';
    return;
  }

  if (!pendingIdempotencyKey) pendingIdempotencyKey = createPurchaseIdempotencyKey();
  if (button) {
    button.disabled = true;
    button.textContent = 'Canjeando gemas…';
  }
  status.textContent = 'Validando saldo de Luxz Gemas…';
  try {
    const outcome = await submitGemsRedemption(accessToken, {
      idempotencyKey: pendingIdempotencyKey,
      items
    });
    if (outcome.ok) {
      cart = [];
      persistCurrentCart();
      resetPurchaseAttempt();
      renderCart(false);
      status.textContent = `✅ ${outcome.message}`;
      await refreshAccountData();
    } else {
      status.textContent = outcome.message;
    }
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Canjear con Luxz Gemas';
    }
  }
});

document.getElementById('payWithWallet')?.addEventListener('click', async () => {
  const status = $<HTMLElement>('#checkoutStatus');
  const button = document.getElementById('payWithWallet') as HTMLButtonElement | null;
  status.textContent = '';

  if (!cart.length) {
    status.textContent = 'Agrega al menos un producto y vuelve a intentarlo.';
    return;
  }

  const values = collectValidatedPlayerValues(cart, $('#playerFields'), status);
  if (!values) return;

  const accessToken = await getAccountAccessToken();
  if (!accessToken) {
    status.textContent = 'Inicia sesión en Mi cuenta para pagar con tu saldo LGC.';
    return;
  }

  if (!skuByKey.size) await refreshCatalog();

  const items: WalletPurchaseItemInput[] = [];
  for (const entry of cart) {
    const gameId = entry.gameId || catalogGames.find((g) => g.name === entry.game)?.id || '';
    const sku = skuByKey.get(makeItemKey(gameId, entry.item[0]));
    if (!sku) {
      status.textContent = `No se pudo resolver el SKU de ${entry.game} · ${entry.item[0]}. Intenta recargar la página.`;
      return;
    }
    const playerData: Record<string, string> = {};
    for (const field of getRequiredCheckoutFields([entry.game])) {
      playerData[field.id] = values.get(field.id) ?? '';
    }
    for (let unit = 0; unit < entry.quantity; unit += 1) {
      items.push({ sku, playerData });
    }
  }

  if (items.length > 20) {
    status.textContent = 'El checkout admite hasta 20 unidades por pedido. Reduce la cantidad antes de continuar.';
    return;
  }

  if (!pendingIdempotencyKey) pendingIdempotencyKey = createPurchaseIdempotencyKey();
  if (button) {
    button.disabled = true;
    button.textContent = 'Procesando pago…';
  }
  status.textContent = 'Validando precios y descontando tu saldo…';

  try {
    const outcome = await submitWalletPurchase(accessToken, {
      idempotencyKey: pendingIdempotencyKey,
      items
    });
    if (outcome.ok) {
      cart = [];
      persistCurrentCart();
      resetPurchaseAttempt();
      renderCart(false);
      status.textContent = `✅ ${outcome.message}`;
      await refreshAccountData();
    } else {
      status.textContent = outcome.message;
    }
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Pagar con saldo LGC';
    }
  }
});

let mpConfig: MercadoPagoPublicConfig = { ...DEFAULT_MERCADO_PAGO_PUBLIC_CONFIG };
let checkoutPreviewObjectUrl: string | null = null;

function renderCheckoutMpCard(): void {
  const details = document.getElementById('checkoutMpDetails');
  if (details) details.innerHTML = renderMercadoPagoDetailsHtml(mpConfig, 'checkout');
}

function clearCheckoutMpReceipt(): void {
  const fileInput = document.getElementById('checkoutMpReceiptFile') as HTMLInputElement | null;
  if (fileInput) fileInput.value = '';
  const preview = document.getElementById('checkoutMpReceiptPreview') as HTMLImageElement | null;
  if (preview) {
    preview.removeAttribute('src');
    preview.hidden = true;
  }
  if (checkoutPreviewObjectUrl) {
    URL.revokeObjectURL(checkoutPreviewObjectUrl);
    checkoutPreviewObjectUrl = null;
  }
}

document.getElementById('checkoutMpBox')?.addEventListener('click', (event) => {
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

document.getElementById('checkoutMpReceiptFile')?.addEventListener('change', (event) => {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  const preview = document.getElementById('checkoutMpReceiptPreview') as HTMLImageElement | null;
  const status = $<HTMLElement>('#checkoutStatus');

  if (checkoutPreviewObjectUrl) {
    URL.revokeObjectURL(checkoutPreviewObjectUrl);
    checkoutPreviewObjectUrl = null;
  }
  if (!file) {
    if (preview) {
      preview.removeAttribute('src');
      preview.hidden = true;
    }
    return;
  }
  const err = validateReceiptFile(file);
  if (err) {
    status.textContent = err;
    input.value = '';
    if (preview) {
      preview.removeAttribute('src');
      preview.hidden = true;
    }
    return;
  }
  status.textContent = '';
  if (preview) {
    checkoutPreviewObjectUrl = URL.createObjectURL(file);
    preview.src = checkoutPreviewObjectUrl;
    preview.hidden = false;
  }
});

document.getElementById('payWithMercadoPago')?.addEventListener('click', async () => {
  const status = $<HTMLElement>('#checkoutStatus');
  const button = document.getElementById('payWithMercadoPago') as HTMLButtonElement | null;
  status.textContent = '';

  if (!cart.length) {
    status.textContent = 'Agrega al menos un producto y vuelve a intentarlo.';
    return;
  }

  const fileInput = document.getElementById('checkoutMpReceiptFile') as HTMLInputElement | null;
  const file = fileInput?.files?.[0] ?? null;
  const fileErr = validateReceiptFile(file);
  if (fileErr || !file) {
    status.textContent = fileErr ?? 'Adjunta la captura de la transferencia.';
    fileInput?.focus();
    return;
  }

  const values = collectValidatedPlayerValues(cart, $('#playerFields'), status);
  if (!values) return;

  const accessToken = await getAccountAccessToken();
  if (!accessToken) {
    status.textContent = 'Inicia sesión en Mi cuenta para enviar tu pedido con Mercado Pago.';
    return;
  }

  if (!skuByKey.size) await refreshCatalog();

  const items: WalletPurchaseItemInput[] = [];
  for (const entry of cart) {
    const gameId = entry.gameId || catalogGames.find((g) => g.name === entry.game)?.id || '';
    const sku = skuByKey.get(makeItemKey(gameId, entry.item[0]));
    if (!sku) {
      status.textContent = `No se pudo resolver el SKU de ${entry.game} · ${entry.item[0]}. Intenta recargar la página.`;
      return;
    }
    const playerData: Record<string, string> = {};
    for (const field of getRequiredCheckoutFields([entry.game])) {
      playerData[field.id] = values.get(field.id) ?? '';
    }
    for (let unit = 0; unit < entry.quantity; unit += 1) {
      items.push({ sku, playerData });
    }
  }

  if (items.length > 20) {
    status.textContent = 'El checkout admite hasta 20 unidades por pedido. Reduce la cantidad antes de continuar.';
    return;
  }

  if (!pendingIdempotencyKey) pendingIdempotencyKey = createPurchaseIdempotencyKey();
  if (button) {
    button.disabled = true;
    button.textContent = 'Enviando comprobante…';
  }
  status.textContent = 'Subiendo tu captura y registrando el pedido…';

  try {
    const outcome = await submitMercadoPagoOrder(accessToken, {
      idempotencyKey: pendingIdempotencyKey,
      items,
      file
    });
    if (outcome.ok) {
      cart = [];
      persistCurrentCart();
      resetPurchaseAttempt();
      clearCheckoutMpReceipt();
      renderCart(false);
      status.textContent = `✅ ${outcome.message}`;
      await refreshAccountData();
    } else {
      status.textContent = outcome.message;
    }
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Enviar pedido con comprobante';
    }
  }
});

bindBinanceQrImage(
  document.getElementById('checkoutBinanceQr') as HTMLImageElement | null,
  document.getElementById('checkoutBinanceQrFallback')
);
document.getElementById('copyCheckoutBinanceId')?.addEventListener('click', (event) => {
  void copyBinancePayId(event.currentTarget as HTMLButtonElement);
});
document.getElementById('openWalletFromCheckout')?.addEventListener('click', () => {
  closeCart();
  document.getElementById('accountOpen')?.click();
});

$('#cartOpen').onclick = () => openCart();
$('#cartClose').onclick = closeCart;
country.onchange = () => {
  if (!catalogView.hidden) renderProducts();
  renderCart();
};
$<HTMLSelectElement>('#checkoutCountry').onchange = () => {
  country.value = $<HTMLSelectElement>('#checkoutCountry').value;
  if (!catalogView.hidden) renderProducts();
  renderCart();
};
$<HTMLSelectElement>('#payment').onchange = updateCheckoutBinanceBox;

$<HTMLButtonElement>('#copyOrder').onclick = async () => {
  const status = $<HTMLElement>('#checkoutStatus');
  const fallback = $<HTMLTextAreaElement>('#orderFallback');
  const button = $<HTMLButtonElement>('#copyOrder');
  status.textContent = '';
  fallback.hidden = true;

  if (!cart.length) {
    status.textContent = 'Agrega al menos un producto y vuelve a intentarlo.';
    return;
  }

  const values = collectValidatedPlayerValues(cart, $('#playerFields'), status);
  if (!values) return;

  const order = buildOrderSummaryText({
    cart,
    countryCode: country.value,
    countryLabel: country.options[country.selectedIndex]?.text ?? country.value,
    paymentMethod: $<HTMLSelectElement>('#payment').value,
    values,
    rates: liveRates
  });

  button.disabled = true;
  button.textContent = 'Copiando…';
  try {
    await navigator.clipboard.writeText(order);
    status.textContent = 'Resumen copiado. Recuerda: todavía no es un pago ni una recarga.';
  } catch {
    fallback.value = order;
    fallback.hidden = false;
    fallback.focus();
    fallback.select();
    status.textContent =
      'No se pudo copiar automáticamente. El resumen está seleccionado para que uses la opción Copiar de tu dispositivo.';
  } finally {
    button.disabled = false;
    button.textContent = 'Copiar resumen del pedido';
  }
};

$('#backGames').onclick = showGames;
$<HTMLInputElement>('#gameSearch').oninput = (event) => {
  renderGames((event.target as HTMLInputElement).value);
};
$('#gameSearchButton').onclick = () => {
  renderGames($<HTMLInputElement>('#gameSearch').value);
  scrollToElement(gallery, 'nearest');
};
$<HTMLInputElement>('#gameSearch').onkeydown = (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    $('#gameSearchButton').click();
  }
};

setInterval(() => void refreshRates(), REFRESH_INTERVAL_MS);
setInterval(() => void refreshCatalog(), REFRESH_INTERVAL_MS);

window.addEventListener('lgc:catalog-refresh', () => {
  void refreshCatalog();
});

subscribeAccountSession(handleAccountSessionChange);
if (currentUserId) handleAccountSessionChange(currentUserId);
else syncCartButtonVisibility();

window.addEventListener('lgc:site-theme-updated', (event) => {
  if (event instanceof CustomEvent) {
    applySiteTheme(normalizeSiteThemePayload(event.detail));
  }
});

window.addEventListener('lgc:mp-config-updated', (event) => {
  if (event instanceof CustomEvent && event.detail) {
    mpConfig = event.detail as MercadoPagoPublicConfig;
    renderCheckoutMpCard();
  }
});

initThemeToggle();
void loadAndApplySiteTheme();
void fetchMercadoPagoConfig().then((cfg) => {
  mpConfig = cfg;
  renderCheckoutMpCard();
});
renderGames();
renderCart();
void refreshRates();
void refreshCatalog();
