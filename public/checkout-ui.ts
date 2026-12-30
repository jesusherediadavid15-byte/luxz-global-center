import { getRequiredCheckoutFields, isBuiltinCheckoutGame } from './checkout-validation';
import { clearFieldErrors, setFieldError } from './form-feedback';
import { localEquivalent, type CartEntry, type LiveRates } from './cart-view';
import { escapeHtml } from './html-escape';
import { applyLocalPriceMargin, formatLocalPrice } from './local-pricing';

export function buildPlayerFieldsHtml(activeGames: ReadonlySet<string>): string {
  let html = '';

  if (activeGames.has('Free Fire')) {
    html +=
      '<label class="field">UID de Free Fire' +
      '<input id="ffUid" name="ff-uid" autocomplete="off" placeholder="Tu UID de Free Fire…" required></label>';
  }
  if (activeGames.has('PUBG Mobile')) {
    html +=
      '<label class="field">UID de PUBG Mobile' +
      '<input id="pubgUid" name="pubg-uid" autocomplete="off" placeholder="Tu UID de PUBG Mobile…" required></label>';
  }
  if (activeGames.has('Blood Strike')) {
    html +=
      '<label class="field">UID de Blood Strike' +
      '<input id="bloodUid" name="blood-uid" autocomplete="off" placeholder="Tu UID de Blood Strike…" required></label>';
  }
  if (activeGames.has('Delta Force')) {
    html +=
      '<label class="field">PIN de Delta Force' +
      '<input id="deltaPin" name="delta-pin" autocomplete="off" placeholder="Tu PIN de Delta Force…" required></label>';
  }
  if (activeGames.has('Mobile Legends')) {
    html +=
      '<label class="field">Player ID' +
      '<input id="playerId" name="player-id" autocomplete="off" placeholder="Tu Player ID…" required></label>' +
      '<label class="field">Zone ID' +
      '<input id="zoneId" name="zone-id" autocomplete="off" placeholder="Tu Zone ID…" required></label>';
  }
  if (activeGames.has('Roblox')) {
    html +=
      '<div class="roblox-warning"><b>Roblox · Datos de tu cuenta</b>' +
      '<p>Selecciona tu categoría de edad y escribe tu usuario exacto.</p></div>' +
      '<label class="field">Categoría de edad' +
      '<select id="robloxAge" name="roblox-age" required>' +
      '<option value="">Selecciona +18 o U18</option>' +
      '<option value="+18">+18</option>' +
      '<option value="U18">U18 (menor de 18)</option>' +
      '</select></label>' +
      '<label class="field">Nombre de usuario de Roblox' +
      '<input id="robloxUsername" name="roblox-username" autocomplete="off" spellcheck="false" placeholder="Usuario exacto de Roblox…" required></label>' +
      '<label class="field roblox-check">' +
      '<input type="checkbox" id="roblox2fa" name="roblox-2fa" required> Confirmo que tengo la verificación en dos pasos activa</label>';
  }

  const customGames = [...activeGames].filter((game) => !isBuiltinCheckoutGame(game));
  if (customGames.length > 0) {
    const label = escapeHtml(`ID de jugador (${customGames.join(', ')})`);
    html +=
      `<label class="field">${label}` +
      '<input id="playerTarget" name="player-target" autocomplete="off" placeholder="Tu ID o usuario de jugador…" required></label>';
  }

  return html;
}

export function renderPlayerFields(
  container: HTMLElement,
  cart: readonly CartEntry[],
  savedValues: Map<string, string>
): void {
  const activeGames = new Set(cart.map((item) => item.game));
  container.innerHTML = buildPlayerFieldsHtml(activeGames);

  container.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select').forEach((input) => {
    const saved = savedValues.get(input.id);
    if (saved !== undefined) {
      if (input instanceof HTMLInputElement && input.type === 'checkbox') {
        input.checked = saved === 'true';
      } else {
        input.value = saved;
      }
    } else {
      savedValues.set(
        input.id,
        input instanceof HTMLInputElement && input.type === 'checkbox'
          ? String(input.checked)
          : input.value
      );
    }
  });
}

export function collectValidatedPlayerValues(
  cart: readonly CartEntry[],
  container: HTMLElement,
  statusEl: HTMLElement
): Map<string, string> | null {
  clearFieldErrors(container);
  const fields = getRequiredCheckoutFields(cart.map((item) => item.game));
  const values = new Map<string, string>();

  for (const field of fields) {
    const input = document.getElementById(field.id) as HTMLInputElement | HTMLSelectElement | null;
    if (!input) {
      statusEl.textContent = `No se encontró el campo de ${field.label}. Actualiza la página y vuelve a intentarlo.`;
      return null;
    }

    const value =
      input instanceof HTMLInputElement && input.type === 'checkbox'
        ? input.checked
          ? 'confirmed'
          : ''
        : input.value.trim();

    if (!value) {
      setFieldError(
        input,
        field.id === 'roblox2fa'
          ? 'Confirma que tienes la verificación en dos pasos activa.'
          : `Completa ${field.label} para continuar.`
      );
      return null;
    }
    values.set(field.id, value);
  }

  return values;
}

export function buildOrderSummaryText(options: {
  cart: readonly CartEntry[];
  countryCode: string;
  countryLabel: string;
  paymentMethod: string;
  values: Map<string, string>;
  rates: LiveRates;
}): string {
  const { cart, countryCode, countryLabel, paymentMethod, values, rates } = options;
  const fields = getRequiredCheckoutFields(cart.map((item) => item.game));

  const lines = cart
    .map((item) => {
      const quantity = item.quantity || 1;
      const local =
        countryCode === 'AR'
          ? formatLocalPrice(
              applyLocalPriceMargin(Number(String(item.ars).replace(/\./g, '')), 'ARS') * quantity,
              'ARS'
            )
          : countryCode === 'VE'
            ? localEquivalent(Number(item.usd) * quantity, 'VES', rates)
            : localEquivalent(Number(item.usd) * quantity, 'COP', rates);
      return `${item.game} - ${item.item[0]} - ${quantity} unidad(es) - ${item.usd} USDT c/u${local ? ` / ${local}` : ''}`;
    })
    .join('\n');

  const extra = fields
    .map(
      (field) =>
        `\n${field.label}: ${
          field.id === 'roblox2fa' ? 'Confirmada por el cliente' : values.get(field.id) ?? ''
        }`
    )
    .join('');

  return (
    `PEDIDO LUXZ GLOBAL CENTER\nPaís: ${countryLabel}\n${lines}${extra}\n` +
    `Método elegido: ${paymentMethod}\n\n` +
    'Pendiente de confirmación de pago e instrucciones oficiales.'
  );
}
