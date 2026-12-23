import type { StoreGameId } from './centralone-store-map.ts';

const MAX_FIELD_LENGTH = 64;

export type SanitizedPlayerData = Record<string, string>;

export type PlayerValidationResult =
  | { ok: true; data: SanitizedPlayerData }
  | { ok: false; error: string };

function readCleanString(raw: Record<string, unknown>, key: string): string {
  const value = raw[key];
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, MAX_FIELD_LENGTH);
}

export function validatePlayerDataForGame(
  gameId: StoreGameId,
  itemGroup: string | null,
  rawInput: unknown
): PlayerValidationResult {
  const raw =
    rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)
      ? (rawInput as Record<string, unknown>)
      : {};

  switch (gameId) {
    case 'ff': {
      const ffUid = readCleanString(raw, 'ffUid');
      if (!ffUid) return { ok: false, error: 'Completa tu UID de Free Fire.' };
      return { ok: true, data: { ffUid } };
    }
    case 'pubg': {
      const pubgUid = readCleanString(raw, 'pubgUid');
      if (!pubgUid) return { ok: false, error: 'Completa tu UID de PUBG Mobile.' };
      return { ok: true, data: { pubgUid } };
    }
    case 'blood': {
      const bloodUid = readCleanString(raw, 'bloodUid');
      if (!bloodUid) return { ok: false, error: 'Completa tu UID de Blood Strike.' };
      return { ok: true, data: { bloodUid } };
    }
    case 'delta': {
      const deltaPin = readCleanString(raw, 'deltaPin');
      if (!deltaPin) return { ok: false, error: 'Completa tu PIN de Delta Force.' };
      return { ok: true, data: { deltaPin } };
    }
    case 'ml': {
      const playerId = readCleanString(raw, 'playerId');
      const zoneId = readCleanString(raw, 'zoneId');
      if (!playerId) return { ok: false, error: 'Completa tu Player ID de Mobile Legends.' };
      if (!zoneId) return { ok: false, error: 'Completa tu Zone ID de Mobile Legends.' };
      return { ok: true, data: { playerId, zoneId } };
    }
    case 'roblox': {
      const robloxAge = readCleanString(raw, 'robloxAge');
      const robloxUsername = readCleanString(raw, 'robloxUsername');
      const roblox2fa = readCleanString(raw, 'roblox2fa');
      if (robloxAge !== '+18' && robloxAge !== 'U18') {
        return { ok: false, error: 'Selecciona tu categoría de edad de Roblox (+18 o U18).' };
      }
      if ((itemGroup === '+18' || itemGroup === 'U18') && robloxAge !== itemGroup) {
        return {
          ok: false,
          error: `Tu categoría de edad (${robloxAge}) no coincide con el paquete Roblox ${itemGroup}.`
        };
      }
      if (!robloxUsername) {
        return { ok: false, error: 'Completa tu nombre de usuario exacto de Roblox.' };
      }
      if (roblox2fa !== 'confirmed') {
        return { ok: false, error: 'Confirma que tienes la verificación en dos pasos activa en Roblox.' };
      }
      return { ok: true, data: { robloxAge, robloxUsername, roblox2fa } };
    }
    default: {
      const playerTarget = readCleanString(raw, 'playerTarget') || readCleanString(raw, 'playerId');
      if (!playerTarget) {
        return { ok: false, error: 'Completa el ID o dato de jugador requerido para este juego.' };
      }
      return { ok: true, data: { playerTarget } };
    }
  }
}
