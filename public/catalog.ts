import { API_ENDPOINTS } from './api-endpoints';
import { bindBinanceQrImage, copyBinancePayId } from './binance-pay-info';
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
let pendingIdempotencyKey: string | null = null;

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
    pendingCartItem = { gameId: game.id, name: item[0] };
    requestAccountLogin('Inicia sesión para agregar productos al carrito.');
    return;
  }

  cart.push({ gameId: game.id, game: game.name, item, usd: item[1], ars: item[2] });
  persistCurrentCart();
  resetPurchaseAttempt();
  renderCart();
  flashAddedFeedback(button);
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

  const directGames = catalogGames.filter((game) =>
    game.name.toLocaleLowerCase('es').includes(query)
  );

  const sections = [
    {
      title: 'Recargas directas',
      description: 'Recarga tus juegos favoritos al instante.',
      games: directGames
    },
    {
      title: 'Gift Cards',
      description: 'Tarjetas digitales para tus plataformas favoritas.',
      games: []
    },
    {
      title: 'Juegos',
      description: 'Descubre juegos digitales para PlayStation y Xbox.',
      games: []
    }
  ];

  gallery.innerHTML = sections.map((section, index) => {
    const cards = section.games.map((game) =>
      `<button class="game-card" data-id="${escapeHtml(game.id)}" aria-label="Abrir catálogo de ${escapeHtml(game.name)}" type="button">` +
      `<span class="game-image"><img src="${escapeHtml(game.logo)}" alt="" width="160" height="160" loading="lazy"></span>` +
      `<span class="game-card-name">${escapeHtml(game.name)}</span>` +
      `</button>`
    ).join('');

    const extraCards = index === 1
      ? ['PlayStation', 'Xbox'].map((name) =>
          `<button class="game-card" type="button" data-store-category="${name}">` +
          `<span class="game-card-name">${name}</span></button>`
        ).join('')
      : index === 2
        ? ['Juegos PlayStation', 'Juegos Xbox'].map((name) =>
            `<button class="game-card" type="button" data-store-category="${name}">` +
            `<span class="game-card-name">${name}</span></button>`
          ).join('')
        : '';

    return `<section class="catalog-group">` +
      `<h2>${section.title}</h2>` +
      `<p>${section.description}</p>` +
      `<div class="game-gallery-section">${cards}${extraCards}</div>` +
      `</section>`;
  }).join('');

  gallery.querySelectorAll<HTMLButtonElement>('.game-card[data-id]').forEach((button) => {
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
          const priceLabel = unavailable ? 'Precio por configurar' : `${escapeHtml(p[1])} USDT`;

          return (
            `<article class="product">` +
            `<div><div class="product-name">${escapeHtml(p[0])}</div>` +
            `<div class="product-type">${escapeHtml(p[3] ?? game.name)}</div></div>` +
            `<div class="product-bottom">` +
            `<div class="price">${priceLabel}<small>${escapeHtml(sublabel)}</small></div>` +
            `<button class="add" data-i="${i}" ${unavailable || outOfStock ? 'disabled' : ''}>${buttonLabel}</button>` +
            `</div></article>`
          );
        })
        .join('');

      return `<section class="catalog-group"><h4 class="catalog-group-title">${escapeHtml(title)}</h4>${warning}<div class="product-grid">${cards}</div></section>`;
    })
    .join('');

  grid.querySelectorAll<HTMLButtonElement>('.add:not(:disabled)').forEach((button) => {
    button.onclick = () => handleAddProductClick(game, Number(button.dataset.i ?? 0), button);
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
    items.push({ sku, playerData });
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

initThemeToggle();
void loadAndApplySiteTheme();
renderGames();
renderCart();
void refreshRates();
void refreshCatalog();
