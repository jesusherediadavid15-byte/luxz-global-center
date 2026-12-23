export type BuiltinStoreGameId = 'ff' | 'roblox' | 'blood' | 'pubg' | 'ml' | 'delta';
export type StoreGameId = BuiltinStoreGameId | (string & {});

export type StoreSkuMapping = {
  sku: string;
  gameId: StoreGameId;
  gameName: string;
  name: string;
  group: string | null;
};

export type DynamicGameRecordLike = {
  id: string;
  name: string;
  is_active: boolean;
};

export type DynamicItemRecordLike = {
  game_id: string;
  sku: string;
  name: string;
  item_group: string | null;
  is_active: boolean;
};

export function mergeStoreMappings(
  baseMap: readonly StoreSkuMapping[],
  dynamicGames: readonly DynamicGameRecordLike[],
  dynamicItems: readonly DynamicItemRecordLike[]
): StoreSkuMapping[] {
  const gameNameById = new Map<string, string>();
  for (const entry of baseMap) {
    if (!gameNameById.has(entry.gameId)) gameNameById.set(entry.gameId, entry.gameName);
  }
  const activeDynamicGameIds = new Set<string>();
  for (const game of dynamicGames) {
    if (game.is_active) {
      gameNameById.set(game.id, game.name);
      activeDynamicGameIds.add(game.id);
    }
  }

  const seenSkus = new Set(baseMap.map((entry) => entry.sku));
  const merged: StoreSkuMapping[] = [...baseMap];

  for (const item of dynamicItems) {
    if (!item.is_active || seenSkus.has(item.sku)) continue;
    const gameName = gameNameById.get(item.game_id);
    if (!gameName) continue;
    const isBuiltinGame = baseMap.some((entry) => entry.gameId === item.game_id);
    if (!isBuiltinGame && !activeDynamicGameIds.has(item.game_id)) continue;

    seenSkus.add(item.sku);
    merged.push({
      sku: item.sku,
      gameId: item.game_id,
      gameName,
      name: item.name,
      group: item.item_group
    });
  }

  return merged;
}

export const CENTRALONE_STORE_MAP: readonly StoreSkuMapping[] = [
  // Free Fire (LATAM, recarga directa sin PIN)
  { sku: 'C1-1VV8KDEM', gameId: 'ff', gameName: 'Free Fire', name: '110 + bono', group: 'Diamantes' },
  { sku: 'C1-XRYZEHKP', gameId: 'ff', gameName: 'Free Fire', name: '341 + bono', group: 'Diamantes' },
  { sku: 'C1-VV2BJ3S8', gameId: 'ff', gameName: 'Free Fire', name: '572 + bono', group: 'Diamantes' },
  { sku: 'C1-6K7C1XZG', gameId: 'ff', gameName: 'Free Fire', name: '1.166 + bono', group: 'Diamantes' },
  { sku: 'C1-1Y48D5A7', gameId: 'ff', gameName: 'Free Fire', name: '2.398 + bono', group: 'Diamantes' },
  { sku: 'C1-NRND5B5N', gameId: 'ff', gameName: 'Free Fire', name: '6.160 + bono', group: 'Diamantes' },
  { sku: 'C1-7ZDQKS93', gameId: 'ff', gameName: 'Free Fire', name: 'Tarjeta básica', group: 'Tarjetas' },
  { sku: 'C1-P0EEEKPC', gameId: 'ff', gameName: 'Free Fire', name: 'Tarjeta semanal', group: 'Tarjetas' },
  { sku: 'C1-8W9JVE0Z', gameId: 'ff', gameName: 'Free Fire', name: 'Tarjeta mensual', group: 'Tarjetas' },
  { sku: 'C1-FWA2MCGD', gameId: 'ff', gameName: 'Free Fire', name: 'Nivel 6', group: 'Subida de nivel' },
  { sku: 'C1-GNA811VB', gameId: 'ff', gameName: 'Free Fire', name: 'Nivel 10', group: 'Subida de nivel' },
  { sku: 'C1-1E9YSEDH', gameId: 'ff', gameName: 'Free Fire', name: 'Nivel 15', group: 'Subida de nivel' },
  { sku: 'C1-V0XCCW2Y', gameId: 'ff', gameName: 'Free Fire', name: 'Nivel 20', group: 'Subida de nivel' },
  { sku: 'C1-F2RMR0TA', gameId: 'ff', gameName: 'Free Fire', name: 'Nivel 25', group: 'Subida de nivel' },
  { sku: 'C1-51V3D1S9', gameId: 'ff', gameName: 'Free Fire', name: 'Nivel 30', group: 'Subida de nivel' },

  // Roblox (roblox-por-usuario, GLOBAL)
  { sku: 'C1-G0VRN1HH', gameId: 'roblox', gameName: 'Roblox', name: '100 Robux +18', group: '+18' },
  { sku: 'C1-9DGWN158', gameId: 'roblox', gameName: 'Roblox', name: '100 Robux U18', group: 'U18' },
  { sku: 'C1-VKKR5W67', gameId: 'roblox', gameName: 'Roblox', name: '200 Robux +18', group: '+18' },
  { sku: 'C1-AV6AWAYP', gameId: 'roblox', gameName: 'Roblox', name: '200 Robux U18', group: 'U18' },
  { sku: 'C1-CF20KY8B', gameId: 'roblox', gameName: 'Roblox', name: '300 Robux +18', group: '+18' },
  { sku: 'C1-YZRXBJCQ', gameId: 'roblox', gameName: 'Roblox', name: '400 Robux +18', group: '+18' },
  { sku: 'C1-SD958T0H', gameId: 'roblox', gameName: 'Roblox', name: '400 Robux U18', group: 'U18' },
  { sku: 'C1-EK73HRJ6', gameId: 'roblox', gameName: 'Roblox', name: '500 Robux +18', group: '+18' },
  { sku: 'C1-XJ8QP6SY', gameId: 'roblox', gameName: 'Roblox', name: '500 Robux U18', group: 'U18' },
  { sku: 'C1-Y17MA1VJ', gameId: 'roblox', gameName: 'Roblox', name: '600 Robux +18', group: '+18' },
  { sku: 'C1-EC5KAYVP', gameId: 'roblox', gameName: 'Roblox', name: '700 Robux +18', group: '+18' },
  { sku: 'C1-RVE5QB40', gameId: 'roblox', gameName: 'Roblox', name: '800 Robux +18', group: '+18' },
  { sku: 'C1-4Q0KKTPB', gameId: 'roblox', gameName: 'Roblox', name: '800 Robux U18', group: 'U18' },
  { sku: 'C1-41N4J7KB', gameId: 'roblox', gameName: 'Roblox', name: '900 Robux +18', group: '+18' },
  { sku: 'C1-RYCX51G1', gameId: 'roblox', gameName: 'Roblox', name: '1.000 Robux +18', group: '+18' },
  { sku: 'C1-CY6FXV6A', gameId: 'roblox', gameName: 'Roblox', name: '1.000 Robux U18', group: 'U18' },
  { sku: 'C1-WRZYH57P', gameId: 'roblox', gameName: 'Roblox', name: '1.100 Robux +18', group: '+18' },
  { sku: 'C1-5X8YB9JF', gameId: 'roblox', gameName: 'Roblox', name: '1.200 Robux +18', group: '+18' },
  { sku: 'C1-CHFCQQJD', gameId: 'roblox', gameName: 'Roblox', name: '1.300 Robux +18', group: '+18' },
  { sku: 'C1-RXGH3XQZ', gameId: 'roblox', gameName: 'Roblox', name: '1.400 Robux +18', group: '+18' },
  { sku: 'C1-7R5WN7F4', gameId: 'roblox', gameName: 'Roblox', name: '1.500 Robux +18', group: '+18' },
  { sku: 'C1-DQNPA80K', gameId: 'roblox', gameName: 'Roblox', name: '1.600 Robux +18', group: '+18' },
  { sku: 'C1-AM6VP6F4', gameId: 'roblox', gameName: 'Roblox', name: '1.700 Robux +18', group: '+18' },
  { sku: 'C1-NRY7V8GS', gameId: 'roblox', gameName: 'Roblox', name: '1.700 Robux U18', group: 'U18' },
  { sku: 'C1-SQ93J3CT', gameId: 'roblox', gameName: 'Roblox', name: '1.800 Robux +18', group: '+18' },
  { sku: 'C1-Q3JMKN31', gameId: 'roblox', gameName: 'Roblox', name: '1.900 Robux +18', group: '+18' },
  { sku: 'C1-S39PTKK8', gameId: 'roblox', gameName: 'Roblox', name: '2.000 Robux +18', group: '+18' },
  { sku: 'C1-6BMEQPZM', gameId: 'roblox', gameName: 'Roblox', name: '2.000 Robux U18', group: 'U18' },
  { sku: 'C1-8QY0SFH3', gameId: 'roblox', gameName: 'Roblox', name: '2.100 Robux +18', group: '+18' },
  { sku: 'C1-XX91B9MY', gameId: 'roblox', gameName: 'Roblox', name: '2.200 Robux +18', group: '+18' },
  { sku: 'C1-YZKN6K30', gameId: 'roblox', gameName: 'Roblox', name: '2.300 Robux +18', group: '+18' },
  { sku: 'C1-Z4HZRD9Z', gameId: 'roblox', gameName: 'Roblox', name: '2.400 Robux +18', group: '+18' },
  { sku: 'C1-J7PYC9ZK', gameId: 'roblox', gameName: 'Roblox', name: '2.500 Robux +18', group: '+18' },
  { sku: 'C1-BYBRKDY9', gameId: 'roblox', gameName: 'Roblox', name: '2.500 Robux U18', group: 'U18' },
  { sku: 'C1-17HKE7QP', gameId: 'roblox', gameName: 'Roblox', name: '3.000 Robux +18', group: '+18' },
  { sku: 'C1-0ZDNB6Q6', gameId: 'roblox', gameName: 'Roblox', name: '3.500 Robux +18', group: '+18' },
  { sku: 'C1-JPJ6VNWC', gameId: 'roblox', gameName: 'Roblox', name: '4.000 Robux +18', group: '+18' },
  { sku: 'C1-AQN6FFWJ', gameId: 'roblox', gameName: 'Roblox', name: '4.500 Robux +18', group: '+18' },
  { sku: 'C1-XBDWB8DW', gameId: 'roblox', gameName: 'Roblox', name: '4.500 Robux U18', group: 'U18' },
  { sku: 'C1-MJN2PVNQ', gameId: 'roblox', gameName: 'Roblox', name: '5.000 Robux +18', group: '+18' },
  { sku: 'C1-X3MXQR1B', gameId: 'roblox', gameName: 'Roblox', name: '5.000 Robux U18', group: 'U18' },

  // Blood Strike (GLOBAL)
  { sku: 'C1-JNRDEXXP', gameId: 'blood', gameName: 'Blood Strike', name: '51 Golds', group: null },
  { sku: 'C1-92YJ44EG', gameId: 'blood', gameName: 'Blood Strike', name: '105 Golds', group: null },
  { sku: 'C1-VQ3S6VPS', gameId: 'blood', gameName: 'Blood Strike', name: '210 Golds', group: null },
  { sku: 'C1-REKNMCW0', gameId: 'blood', gameName: 'Blood Strike', name: '320 Golds', group: null },
  { sku: 'C1-1PS18MRN', gameId: 'blood', gameName: 'Blood Strike', name: '540 Golds', group: null },
  { sku: 'C1-G89G8XMJ', gameId: 'blood', gameName: 'Blood Strike', name: '640 Golds', group: null },
  { sku: 'C1-D5QDKK8F', gameId: 'blood', gameName: 'Blood Strike', name: '645 Golds', group: null },
  { sku: 'C1-V6DXF5DC', gameId: 'blood', gameName: 'Blood Strike', name: '750 Golds', group: null },
  { sku: 'C1-W0MWTGKR', gameId: 'blood', gameName: 'Blood Strike', name: '860 Golds', group: null },
  { sku: 'C1-3579BH5D', gameId: 'blood', gameName: 'Blood Strike', name: '965 Golds', group: null },
  { sku: 'C1-KDRE3Y02', gameId: 'blood', gameName: 'Blood Strike', name: '1.100 Golds', group: null },
  { sku: 'C1-E79N2ERD', gameId: 'blood', gameName: 'Blood Strike', name: '2.260 Golds', group: null },
  { sku: 'C1-ZKVD2BQ2', gameId: 'blood', gameName: 'Blood Strike', name: '3.360 Golds', group: null },
  { sku: 'C1-HDJSME0Q', gameId: 'blood', gameName: 'Blood Strike', name: '5.800 Golds', group: null },

  // PUBG Mobile (GLOBAL, recarga directa)
  { sku: 'C1-JEFHMHV8', gameId: 'pubg', gameName: 'PUBG Mobile', name: '60 UC', group: 'UC' },
  { sku: 'C1-2XQFWW6W', gameId: 'pubg', gameName: 'PUBG Mobile', name: '325 UC', group: 'UC' },
  { sku: 'C1-DJ0SP84N', gameId: 'pubg', gameName: 'PUBG Mobile', name: '660 UC', group: 'UC' },
  { sku: 'C1-7YMKXF70', gameId: 'pubg', gameName: 'PUBG Mobile', name: '1.800 UC', group: 'UC' },
  { sku: 'C1-XPBXYNY7', gameId: 'pubg', gameName: 'PUBG Mobile', name: '3.850 UC', group: 'UC' },
  { sku: 'C1-57TCYC7S', gameId: 'pubg', gameName: 'PUBG Mobile', name: '8.100 UC', group: 'UC' },
  { sku: 'C1-YGJVQWEM', gameId: 'pubg', gameName: 'PUBG Mobile', name: 'Prime 6 meses', group: 'Prime' },
  { sku: 'C1-W56512A7', gameId: 'pubg', gameName: 'PUBG Mobile', name: 'Prime 12 meses', group: 'Prime' },
  { sku: 'C1-RR1RZ2A6', gameId: 'pubg', gameName: 'PUBG Mobile', name: 'Prime Plus 6 meses', group: 'Prime' },
  { sku: 'C1-EHFGHWPX', gameId: 'pubg', gameName: 'PUBG Mobile', name: 'Prime Plus 12 meses', group: 'Prime' },

  // Mobile Legends (GLOBAL)
  { sku: 'C1-DE05DPRR', gameId: 'ml', gameName: 'Mobile Legends', name: '112 diamantes', group: null },
  { sku: 'C1-MD8EJF43', gameId: 'ml', gameName: 'Mobile Legends', name: '172 diamantes', group: null },
  { sku: 'C1-V0038DA4', gameId: 'ml', gameName: 'Mobile Legends', name: '257 diamantes', group: null },
  { sku: 'C1-RXZ5B8FD', gameId: 'ml', gameName: 'Mobile Legends', name: '275 diamantes', group: null },
  { sku: 'C1-6Y35T9K8', gameId: 'ml', gameName: 'Mobile Legends', name: '344 diamantes', group: null },
  { sku: 'C1-WNQKCX4Z', gameId: 'ml', gameName: 'Mobile Legends', name: '430 diamantes', group: null },
  { sku: 'C1-23G28JMZ', gameId: 'ml', gameName: 'Mobile Legends', name: '565 diamantes', group: null },
  { sku: 'C1-E7HC15ME', gameId: 'ml', gameName: 'Mobile Legends', name: '792 diamantes', group: null },
  { sku: 'C1-WWWK68TW', gameId: 'ml', gameName: 'Mobile Legends', name: '964 diamantes', group: null },
  { sku: 'C1-07C1F35C', gameId: 'ml', gameName: 'Mobile Legends', name: '1.136 diamantes', group: null },
  { sku: 'C1-KA5SQ3FF', gameId: 'ml', gameName: 'Mobile Legends', name: '1.498 diamantes', group: null },
  { sku: 'C1-HG8H5KTF', gameId: 'ml', gameName: 'Mobile Legends', name: '2.539 diamantes', group: null },
  { sku: 'C1-X2GTSYFA', gameId: 'ml', gameName: 'Mobile Legends', name: '3.073 diamantes', group: null },
  { sku: 'C1-1QZ96F41', gameId: 'ml', gameName: 'Mobile Legends', name: '4.032 diamantes', group: null },
  { sku: 'C1-ZC2JTQ00', gameId: 'ml', gameName: 'Mobile Legends', name: '5.100 diamantes', group: null },

  // Delta Force (delta-force-coins-steam, GLOBAL PIN)
  { sku: 'C1-50D2ZP6S', gameId: 'delta', gameName: 'Delta Force', name: '300 Coins', group: null },
  { sku: 'C1-FTSKSQXQ', gameId: 'delta', gameName: 'Delta Force', name: '420 Coins', group: null },
  { sku: 'C1-Z47HENEE', gameId: 'delta', gameName: 'Delta Force', name: '680 Coins', group: null },
  { sku: 'C1-5ZBNN15W', gameId: 'delta', gameName: 'Delta Force', name: '1.280 Coins', group: null },
  { sku: 'C1-FPS25CP7', gameId: 'delta', gameName: 'Delta Force', name: '1.680 Coins', group: null },
  { sku: 'C1-7DC58YVN', gameId: 'delta', gameName: 'Delta Force', name: '3.280 Coins', group: null },
  { sku: 'C1-XRPXH39X', gameId: 'delta', gameName: 'Delta Force', name: '6.480 Coins', group: null }
];
