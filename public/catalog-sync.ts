export const DEFAULT_ARS_PER_USDT = 1740;

export type StoreItemTuple = [string, string | null, string | null, string?];

export type StoreGame = {
  id: string;
  name: string;
  logo: string;
  subtitle: string;
  playerFieldLabel?: string;
  items: StoreItemTuple[];
};

export type DynamicGameMeta = {
  id: string;
  name: string;
  logo: string;
  subtitle: string;
  playerFieldLabel?: string;
};

export type LiveCatalogItem = {
  gameId: string;
  name: string;
  group?: string | null;
  priceUsdt: number | null;
  inStock: boolean;
  sku?: string;
  bonusGems?: number;
  redeemGemsCost?: number | null;
};

export type LiveCatalogPayload = {
  updatedAt?: string;
  items: LiveCatalogItem[];
  dynamicGames?: DynamicGameMeta[];
};

export type AppliedCatalogResult = {
  games: StoreGame[];
  outOfStockKeys: Set<string>;
  skuByKey: Map<string, string>;
  bonusGemsByKey: Map<string, number>;
  redeemGemsByKey: Map<string, number>;
  updatedCount: number;
  outOfStockCount: number;
  updatedAt: string | null;
};

export type CartItemLike = {
  game: string;
  item: StoreItemTuple;
  usd: string | null;
  ars: string | null;
};

export function makeItemKey(gameId: string, itemName: string): string {
  return `${gameId}|${itemName}`;
}

export function formatArsFromUsdt(usdt: number, arsPerUsdt = DEFAULT_ARS_PER_USDT): string {
  const rounded = Math.round((usdt * arsPerUsdt) / 10) * 10;
  return rounded.toLocaleString('es-AR');
}

export function isValidLiveCatalogPayload(value: unknown): value is LiveCatalogPayload {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.items)) return false;

  return record.items.every((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const item = entry as Record<string, unknown>;
    return (
      typeof item.gameId === 'string' &&
      typeof item.name === 'string' &&
      typeof item.inStock === 'boolean' &&
      (item.priceUsdt === null || typeof item.priceUsdt === 'number')
    );
  });
}

export function applyLiveCatalog(
  baseGames: readonly StoreGame[],
  payload: LiveCatalogPayload,
  arsPerUsdt = DEFAULT_ARS_PER_USDT
): AppliedCatalogResult {
  const byKey = new Map<string, LiveCatalogItem>();
  for (const item of payload.items) {
    byKey.set(makeItemKey(item.gameId, item.name), item);
  }

  const outOfStockKeys = new Set<string>();
  const skuByKey = new Map<string, string>();
  const bonusGemsByKey = new Map<string, number>();
  const redeemGemsByKey = new Map<string, number>();
  let updatedCount = 0;

  const games: StoreGame[] = baseGames.map((game) => {
    const items: StoreItemTuple[] = game.items.map((tuple) => {
      const key = makeItemKey(game.id, tuple[0]);
      const live = byKey.get(key);
      if (!live) return [...tuple] as StoreItemTuple;

      if (typeof live.sku === 'string' && live.sku.trim().length > 0) {
        skuByKey.set(key, live.sku.trim());
      }
      if (typeof live.bonusGems === 'number' && Number.isFinite(live.bonusGems) && live.bonusGems > 0) {
        bonusGemsByKey.set(key, Math.floor(live.bonusGems));
      }
      if (
        typeof live.redeemGemsCost === 'number' &&
        Number.isFinite(live.redeemGemsCost) &&
        live.redeemGemsCost > 0
      ) {
        redeemGemsByKey.set(key, Math.ceil(live.redeemGemsCost));
      }

      const hasValidPrice =
        typeof live.priceUsdt === 'number' && Number.isFinite(live.priceUsdt) && live.priceUsdt > 0;

      if (!live.inStock) {
        outOfStockKeys.add(key);
      }

      if (!hasValidPrice) {
        return [...tuple] as StoreItemTuple;
      }

      const next = [...tuple] as StoreItemTuple;
      next[1] = (live.priceUsdt as number).toFixed(2);
      next[2] = formatArsFromUsdt(live.priceUsdt as number, arsPerUsdt);
      updatedCount += 1;
      return next;
    });

    return { ...game, items };
  });

  if (Array.isArray(payload.dynamicGames)) {
    const existingIds = new Set(games.map((g) => g.id));
    for (const meta of payload.dynamicGames) {
      if (!meta || typeof meta.id !== 'string' || existingIds.has(meta.id)) continue;
      existingIds.add(meta.id);
      const dynamicItems: StoreItemTuple[] = [];
      for (const live of payload.items) {
        if (live.gameId !== meta.id) continue;
        const key = makeItemKey(meta.id, live.name);
        if (typeof live.sku === 'string' && live.sku.trim().length > 0) {
          skuByKey.set(key, live.sku.trim());
        }
        if (
          typeof live.bonusGems === 'number' &&
          Number.isFinite(live.bonusGems) &&
          live.bonusGems > 0
        ) {
          bonusGemsByKey.set(key, Math.floor(live.bonusGems));
        }
        if (
          typeof live.redeemGemsCost === 'number' &&
          Number.isFinite(live.redeemGemsCost) &&
          live.redeemGemsCost > 0
        ) {
          redeemGemsByKey.set(key, Math.ceil(live.redeemGemsCost));
        }
        const hasValidPrice =
          typeof live.priceUsdt === 'number' && Number.isFinite(live.priceUsdt) && live.priceUsdt > 0;
        if (!live.inStock) outOfStockKeys.add(key);
        const usd = hasValidPrice ? (live.priceUsdt as number).toFixed(2) : null;
        const ars = hasValidPrice ? formatArsFromUsdt(live.priceUsdt as number, arsPerUsdt) : null;
        if (hasValidPrice) updatedCount += 1;
        dynamicItems.push(
          live.group ? [live.name, usd, ars, live.group] : [live.name, usd, ars]
        );
      }
      games.push({
        id: meta.id,
        name: meta.name,
        logo: meta.logo,
        subtitle: meta.subtitle || 'Paquetes disponibles',
        playerFieldLabel: meta.playerFieldLabel || 'ID de jugador',
        items: dynamicItems
      });
    }
  }

  return {
    games,
    outOfStockKeys,
    skuByKey,
    bonusGemsByKey,
    redeemGemsByKey,
    updatedCount,
    outOfStockCount: outOfStockKeys.size,
    updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : null
  };
}

export function syncCartItemPrices<T extends CartItemLike>(
  cart: readonly T[],
  games: readonly StoreGame[]
): T[] {
  const byGameNameAndItem = new Map<string, StoreItemTuple>();
  for (const game of games) {
    for (const tuple of game.items) {
      byGameNameAndItem.set(makeItemKey(game.name, tuple[0]), tuple);
    }
  }

  return cart.map((entry) => {
    const latest = byGameNameAndItem.get(makeItemKey(entry.game, entry.item[0]));
    if (!latest || !latest[1] || !latest[2]) return entry;
    return {
      ...entry,
      item: latest,
      usd: latest[1],
      ars: latest[2]
    };
  });
}
