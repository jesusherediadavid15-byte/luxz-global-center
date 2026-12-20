import { describe, expect, it } from 'vitest';
import { getRequiredCheckoutFields } from '../public/checkout-validation.ts';

describe('checkout field requirements', () => {
  it('returns only fields needed by games in the cart', () => {
    expect(getRequiredCheckoutFields(['Free Fire', 'Mobile Legends'])).toEqual([
      { id: 'ffUid', label: 'UID de Free Fire' },
      { id: 'playerId', label: 'Player ID' },
      { id: 'zoneId', label: 'Zone ID' }
    ]);
  });

  it('requires the Delta Force PIN and all Roblox confirmations', () => {
    expect(getRequiredCheckoutFields(['Delta Force', 'Roblox'])).toEqual([
      { id: 'deltaPin', label: 'PIN de Delta Force' },
      { id: 'robloxAge', label: 'Categoría de edad' },
      { id: 'robloxUsername', label: 'Nombre de usuario de Roblox' },
      { id: 'roblox2fa', label: 'Verificación en dos pasos' }
    ]);
  });

  it('returns no player fields for an empty cart', () => {
    expect(getRequiredCheckoutFields([])).toEqual([]);
  });

  it('does not duplicate fields when the cart has multiple products for one game', () => {
    expect(getRequiredCheckoutFields(['Free Fire', 'Free Fire'])).toEqual([
      { id: 'ffUid', label: 'UID de Free Fire' }
    ]);
  });
});
