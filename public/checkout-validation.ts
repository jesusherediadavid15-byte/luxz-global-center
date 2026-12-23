export type CheckoutField = {
  id: string;
  label: string;
};

const requiredFieldsByGame: Record<string, CheckoutField[]> = {
  'Free Fire': [{ id: 'ffUid', label: 'UID de Free Fire' }],
  'PUBG Mobile': [{ id: 'pubgUid', label: 'UID de PUBG Mobile' }],
  'Blood Strike': [{ id: 'bloodUid', label: 'UID de Blood Strike' }],
  'Delta Force': [{ id: 'deltaPin', label: 'PIN de Delta Force' }],
  'Mobile Legends': [
    { id: 'playerId', label: 'Player ID' },
    { id: 'zoneId', label: 'Zone ID' }
  ],
  Roblox: [
    { id: 'robloxAge', label: 'Categoría de edad' },
    { id: 'robloxUsername', label: 'Nombre de usuario de Roblox' },
    { id: 'roblox2fa', label: 'Verificación en dos pasos' }
  ]
};

export function isBuiltinCheckoutGame(gameName: string): boolean {
  return Object.prototype.hasOwnProperty.call(requiredFieldsByGame, gameName);
}

export function getRequiredCheckoutFields(games: readonly string[]): CheckoutField[] {
  const fields: CheckoutField[] = [];
  const seenIds = new Set<string>();
  for (const game of new Set(games)) {
    const gameFields = requiredFieldsByGame[game] ?? [
      { id: 'playerTarget', label: `ID de jugador (${game})` }
    ];
    for (const field of gameFields) {
      if (seenIds.has(field.id)) continue;
      seenIds.add(field.id);
      fields.push(field);
    }
  }
  return fields;
}
