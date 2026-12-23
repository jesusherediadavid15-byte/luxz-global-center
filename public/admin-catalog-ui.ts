import {
  fetchOwnerCatalog,
  searchCentralOneSkus,
  submitOwnerCatalogAction,
  type OwnerCatalogGame,
  type OwnerCatalogItem
} from './admin-catalog-client';
import { escapeHtml as safe } from './html-escape';

export type OwnerCatalogController = {
  setVisible: (visible: boolean) => void;
  load: () => Promise<void>;
};

export function createOwnerCatalogController(deps: {
  getAccessToken: () => Promise<string>;
  onCatalogUpdated?: () => void;
}): OwnerCatalogController {
  let visible = false;
  let games: OwnerCatalogGame[] = [];
  let items: OwnerCatalogItem[] = [];

  const section = () => document.getElementById('ownerCatalogSection');
  const setStatus = (text: string): void => {
    const el = document.getElementById('ownerCatalogStatus');
    if (el) el.textContent = text;
  };

  function setVisible(next: boolean): void {
    visible = next;
    const el = section();
    if (el) el.hidden = !visible;
  }

  function renderGameSelector(): void {
    const select = document.getElementById('ownerItemGameSelect') as HTMLSelectElement | null;
    if (!select) return;
    const current = select.value;
    select.innerHTML = games.length
      ? games
          .map((g) => `<option value="${safe(g.id)}">${safe(g.name)} (${safe(g.id)})</option>`)
          .join('')
      : '<option value="">Crea un juego primero</option>';
    if (current && games.some((g) => g.id === current)) select.value = current;
  }

  function renderCatalogList(): void {
    const listEl = document.getElementById('ownerCatalogList');
    if (!listEl) return;
    if (!games.length) {
      listEl.innerHTML = '<p>Aún no agregaste juegos personalizados.</p>';
      return;
    }

    listEl.innerHTML = games
      .map((game) => {
        const gameItems = items.filter((item) => item.game_id === game.id);
        const itemsHtml = gameItems.length
          ? gameItems
              .map(
                (item) =>
                  `<div class="owner-sku-row">` +
                  `<span><b>${safe(item.name)}</b> · <code>${safe(item.sku)}</code>` +
                  `${item.item_group ? ` · ${safe(item.item_group)}` : ''}</span>` +
                  `<button type="button" class="text-btn clear-cart-btn" data-owner-delete-item="${safe(item.id)}">Eliminar</button>` +
                  `</div>`
              )
              .join('')
          : '<small>Sin paquetes (SKUs) todavía.</small>';

        return (
          `<div class="account-row">` +
          `<b>${safe(game.name)} <code>(${safe(game.id)})</code> · ${game.is_active ? 'Activo' : 'Pausado'}</b>` +
          `<small>${safe(game.subtitle)} · Campo: ${safe(game.player_field_label)}</small>` +
          `<div class="admin-row-actions">` +
          `<button type="button" class="secondary-btn" data-owner-toggle-game="${safe(game.id)}" data-next-active="${String(!game.is_active)}">` +
          `${game.is_active ? 'Pausar juego' : 'Activar juego'}</button>` +
          `</div>` +
          `<div class="owner-sku-list">${itemsHtml}</div>` +
          `</div>`
        );
      })
      .join('');
  }

  async function load(): Promise<void> {
    if (!visible) return;
    setStatus('Cargando juegos personalizados…');
    const token = await deps.getAccessToken();
    const res = await fetchOwnerCatalog(token);
    if (!res.ok) {
      setStatus(res.message);
      return;
    }
    games = res.games;
    items = res.items;
    renderGameSelector();
    renderCatalogList();
    setStatus(`${games.length} juegos personalizados · ${items.length} paquetes.`);
  }

  document.getElementById('ownerAddGameButton')?.addEventListener('click', async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    const nameInput = document.getElementById('ownerGameName') as HTMLInputElement | null;
    const logoInput = document.getElementById('ownerGameLogo') as HTMLInputElement | null;
    const subtitleInput = document.getElementById('ownerGameSubtitle') as HTMLInputElement | null;
    const fieldInput = document.getElementById('ownerGamePlayerField') as HTMLInputElement | null;
    if (!nameInput || !logoInput) return;

    button.disabled = true;
    try {
      const token = await deps.getAccessToken();
      const res = await submitOwnerCatalogAction(token, {
        action: 'save_game',
        name: nameInput.value.trim(),
        logo: logoInput.value.trim(),
        subtitle: subtitleInput?.value.trim() || undefined,
        playerFieldLabel: fieldInput?.value.trim() || undefined
      });
      setStatus(res.message);
      if (res.ok) {
        nameInput.value = '';
        logoInput.value = '';
        if (subtitleInput) subtitleInput.value = '';
        await load();
        deps.onCatalogUpdated?.();
      }
    } finally {
      button.disabled = false;
    }
  });

  document.getElementById('ownerSearchC1Button')?.addEventListener('click', async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    const queryInput = document.getElementById('ownerSearchC1Input') as HTMLInputElement | null;
    const resultsEl = document.getElementById('ownerSearchC1Results');
    if (!queryInput || !resultsEl) return;

    button.disabled = true;
    setStatus('Buscando productos en Central One…');
    try {
      const token = await deps.getAccessToken();
      const res = await searchCentralOneSkus(token, queryInput.value);
      if (!res.ok) {
        setStatus(res.message);
        return;
      }
      setStatus(`${res.matches.length} resultados encontrados en Central One.`);
      resultsEl.innerHTML = res.matches.length
        ? res.matches
            .map(
              (match) =>
                `<div class="owner-sku-row">` +
                `<span><b>${safe(match.name)}</b>` +
                `<small><code>${safe(match.sku)}</code>` +
                `${match.region ? ` · ${safe(match.region)}` : ''}` +
                `${match.priceUsdt !== null ? ` · ${match.priceUsdt.toFixed(2)} USDT` : ''}` +
                `${match.inStock ? '' : ' · Sin stock'}</small></span>` +
                `<button type="button" class="secondary-btn" data-use-sku="${safe(match.sku)}" data-use-name="${safe(match.name)}">Usar SKU</button>` +
                `</div>`
            )
            .join('')
        : '<p>Sin coincidencias activas en Central One.</p>';
    } finally {
      button.disabled = false;
    }
  });

  document.getElementById('ownerSearchC1Results')?.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) return;
    const sku = target.dataset.useSku;
    const name = target.dataset.useName;
    if (!sku) return;
    const skuInput = document.getElementById('ownerItemSku') as HTMLInputElement | null;
    const nameInput = document.getElementById('ownerItemName') as HTMLInputElement | null;
    if (skuInput) skuInput.value = sku;
    if (nameInput && name) nameInput.value = name.slice(0, 80);
    setStatus(`SKU ${sku} seleccionado. Elige el juego y pulsa Agregar paquete.`);
  });

  document.getElementById('ownerAddItemButton')?.addEventListener('click', async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    const gameSelect = document.getElementById('ownerItemGameSelect') as HTMLSelectElement | null;
    const skuInput = document.getElementById('ownerItemSku') as HTMLInputElement | null;
    const nameInput = document.getElementById('ownerItemName') as HTMLInputElement | null;
    const groupInput = document.getElementById('ownerItemGroup') as HTMLInputElement | null;
    if (!gameSelect || !skuInput || !nameInput) return;

    button.disabled = true;
    try {
      const token = await deps.getAccessToken();
      const res = await submitOwnerCatalogAction(token, {
        action: 'add_item',
        gameId: gameSelect.value,
        sku: skuInput.value.trim(),
        name: nameInput.value.trim(),
        itemGroup: groupInput?.value.trim() || undefined
      });
      setStatus(res.message);
      if (res.ok) {
        skuInput.value = '';
        nameInput.value = '';
        if (groupInput) groupInput.value = '';
        await load();
        deps.onCatalogUpdated?.();
      }
    } finally {
      button.disabled = false;
    }
  });

  document.getElementById('ownerCatalogList')?.addEventListener('click', async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) return;

    const toggleGameId = target.dataset.ownerToggleGame;
    if (toggleGameId) {
      const nextActive = target.dataset.nextActive === 'true';
      target.disabled = true;
      try {
        const token = await deps.getAccessToken();
        const res = await submitOwnerCatalogAction(token, {
          action: 'toggle_game',
          gameId: toggleGameId,
          isActive: nextActive
        });
        setStatus(res.message);
        if (res.ok) {
          await load();
          deps.onCatalogUpdated?.();
        }
      } finally {
        target.disabled = false;
      }
      return;
    }

    const deleteItemId = target.dataset.ownerDeleteItem;
    if (deleteItemId) {
      if (!confirm('¿Eliminar este paquete del catálogo?')) return;
      target.disabled = true;
      try {
        const token = await deps.getAccessToken();
        const res = await submitOwnerCatalogAction(token, {
          action: 'delete_item',
          itemId: deleteItemId
        });
        setStatus(res.message);
        if (res.ok) {
          await load();
          deps.onCatalogUpdated?.();
        }
      } finally {
        target.disabled = false;
      }
    }
  });

  return { setVisible, load };
}
