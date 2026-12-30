import { normalizeCartQuantity, type CartEntry } from './cart-view';
import { makeItemKey, type StoreGame } from './catalog-sync';

export type SavedCartItemRef = {
  gameId: string;
  name: string;
  quantity?: number;
};

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const CART_STORAGE_PREFIX = 'lgc-cart:';
const MAX_SAVED_CART_ITEMS = 50;

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function cartStorageKey(userId: string): string {
  return `${CART_STORAGE_PREFIX}${userId.trim()}`;
}

export function resolveCartEntry(
  ref: SavedCartItemRef,
  catalogGames: readonly StoreGame[],
  outOfStockKeys: ReadonlySet<string>
): CartEntry | null {
  const game = catalogGames.find((entry) => entry.id === ref.gameId);
  if (!game) return null;
  const item = game.items.find((tuple) => tuple[0] === ref.name);
  if (!item || !item[1] || !item[2]) return null;
  if (outOfStockKeys.has(makeItemKey(game.id, item[0]))) return null;
  return {
    gameId: game.id,
    game: game.name,
    item,
    usd: item[1],
    ars: item[2],
    quantity: normalizeCartQuantity(ref.quantity ?? 1)
  };
}

export function hydrateSavedCart(
  refs: readonly SavedCartItemRef[],
  catalogGames: readonly StoreGame[],
  outOfStockKeys: ReadonlySet<string>
): CartEntry[] {
  const hydrated: CartEntry[] = [];
  for (const ref of refs.slice(0, MAX_SAVED_CART_ITEMS)) {
    const entry = resolveCartEntry(ref, catalogGames, outOfStockKeys);
    if (entry) hydrated.push(entry);
  }
  return hydrated;
}

export function saveUserCart(
  userId: string,
  cart: readonly CartEntry[],
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage || !userId.trim()) return;
  const key = cartStorageKey(userId);
  try {
    if (!cart.length) {
      storage.removeItem(key);
      return;
    }
    const payload: SavedCartItemRef[] = cart
      .slice(0, MAX_SAVED_CART_ITEMS)
      .map((entry) => ({
        gameId: entry.gameId,
        name: entry.item[0],
        quantity: normalizeCartQuantity(entry.quantity)
      }));
    storage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private mode failures.
  }
}

export function loadUserCart(
  userId: string,
  catalogGames: readonly StoreGame[],
  outOfStockKeys: ReadonlySet<string>,
  storage: StorageLike | null = getDefaultStorage()
): CartEntry[] {
  if (!storage || !userId.trim()) return [];
  try {
    const raw = storage.getItem(cartStorageKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const refs: SavedCartItemRef[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as SavedCartItemRef).gameId === 'string' &&
        typeof (item as SavedCartItemRef).name === 'string'
      ) {
        refs.push({
          gameId: (item as SavedCartItemRef).gameId,
          name: (item as SavedCartItemRef).name,
          quantity:
            typeof (item as SavedCartItemRef).quantity === 'number'
              ? normalizeCartQuantity((item as SavedCartItemRef).quantity as number)
              : 1
        });
      }
    }
    return hydrateSavedCart(refs, catalogGames, outOfStockKeys);
  } catch {
    return [];
  }
}
