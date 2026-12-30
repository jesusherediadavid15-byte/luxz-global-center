import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  getCurrentAccountUserId,
  notifyAccountSessionChange,
  registerAccountSessionBridge,
  requestAccountLogin,
  resetAccountSessionStateForTests,
  subscribeAccountSession
} from '../public/account-session';
import {
  cartStorageKey,
  hydrateSavedCart,
  loadUserCart,
  saveUserCart,
  type StorageLike
} from '../public/cart-storage';
import { makeItemKey, type StoreGame } from '../public/catalog-sync';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    }
  };
}

const SAMPLE_GAMES: StoreGame[] = [
  {
    id: 'ff',
    name: 'Free Fire',
    image: '/images/ff.png',
    items: [
      ['100 Diamantes', '0.95', '1.653', 'Diamantes'],
      ['310 Diamantes', '2.85', '4.959', 'Diamantes'],
      ['Pase Élite', null, null, 'Pases · Próximamente']
    ]
  },
  {
    id: 'roblox',
    name: 'Roblox',
    image: '/images/roblox.png',
    items: [['400 Robux', '5.10', '8.874', 'Robux']]
  }
];

describe('cart-storage', () => {
  it('saves and restores cart items isolated per user', () => {
    const storage = createMemoryStorage();
    const cartA = hydrateSavedCart(
      [{ gameId: 'ff', name: '100 Diamantes' }],
      SAMPLE_GAMES,
      new Set()
    );
    const cartB = hydrateSavedCart(
      [{ gameId: 'roblox', name: '400 Robux' }],
      SAMPLE_GAMES,
      new Set()
    );

    saveUserCart('user-a', cartA, storage);
    saveUserCart('user-b', cartB, storage);

    expect(loadUserCart('user-a', SAMPLE_GAMES, new Set(), storage)).toHaveLength(1);
    expect(loadUserCart('user-a', SAMPLE_GAMES, new Set(), storage)[0]?.item[0]).toBe(
      '100 Diamantes'
    );
    expect(loadUserCart('user-b', SAMPLE_GAMES, new Set(), storage)[0]?.item[0]).toBe('400 Robux');
  });

  it('saves and restores quantities without changing existing cart entries', () => {
    const storage = createMemoryStorage();
    const cart = hydrateSavedCart(
      [
        { gameId: 'ff', name: '100 Diamantes', quantity: 3 },
        { gameId: 'roblox', name: '400 Robux' }
      ],
      SAMPLE_GAMES,
      new Set()
    );

    saveUserCart('user-a', cart, storage);
    const restored = loadUserCart('user-a', SAMPLE_GAMES, new Set(), storage);

    expect(restored.map((entry) => entry.quantity)).toEqual([3, 1]);
  });

  it('removes storage entry when saving an empty cart', () => {
    const storage = createMemoryStorage();
    const cart = hydrateSavedCart(
      [{ gameId: 'ff', name: '100 Diamantes' }],
      SAMPLE_GAMES,
      new Set()
    );
    saveUserCart('user-a', cart, storage);
    expect(storage.store.has(cartStorageKey('user-a'))).toBe(true);

    saveUserCart('user-a', [], storage);
    expect(storage.store.has(cartStorageKey('user-a'))).toBe(false);
  });

  it('skips out-of-stock, unavailable, and corrupt saved entries safely', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      cartStorageKey('user-a'),
      JSON.stringify([
        { gameId: 'ff', name: '100 Diamantes' },
        { gameId: 'ff', name: '310 Diamantes' },
        { gameId: 'ff', name: 'Pase Élite' },
        { gameId: 'unknown', name: 'Ghost' },
        { bad: true }
      ])
    );

    const outOfStock = new Set([makeItemKey('ff', '310 Diamantes')]);
    const restored = loadUserCart('user-a', SAMPLE_GAMES, outOfStock, storage);
    expect(restored.map((entry) => entry.item[0])).toEqual(['100 Diamantes']);

    storage.setItem(cartStorageKey('user-corrupt'), '{not-json');
    expect(loadUserCart('user-corrupt', SAMPLE_GAMES, new Set(), storage)).toEqual([]);
  });
});

describe('account-session bridge', () => {
  beforeEach(() => {
    resetAccountSessionStateForTests();
  });

  it('notifies subscribers only when userId changes and supports unsubscribe', () => {
    const seen: Array<string | null> = [];
    const unsubscribe = subscribeAccountSession((userId) => seen.push(userId));

    notifyAccountSessionChange('user-1');
    notifyAccountSessionChange('user-1');
    notifyAccountSessionChange(null);
    notifyAccountSessionChange(null);

    expect(seen).toEqual(['user-1', null]);
    expect(getCurrentAccountUserId()).toBeNull();

    unsubscribe();
    notifyAccountSessionChange('user-2');
    expect(seen).toEqual(['user-1', null]);
    expect(getCurrentAccountUserId()).toBe('user-2');
  });

  it('forwards requestAccountLogin notice to registered bridge', () => {
    const openAccountModal = vi.fn();
    registerAccountSessionBridge({
      getAccessToken: async () => null,
      refreshAccountData: async () => {},
      openAccountModal
    });

    requestAccountLogin('Inicia sesión para agregar productos al carrito.');
    expect(openAccountModal).toHaveBeenCalledWith('Inicia sesión para agregar productos al carrito.');
  });
});
