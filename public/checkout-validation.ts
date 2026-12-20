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

export function getRequiredCheckoutFields(games: readonly string[]): CheckoutField[] {
  return [...new Set(games)].flatMap(game => requiredFieldsByGame[game] ?? []);
}
