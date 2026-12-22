export const BINANCE_PAY_ID = '1263548233';
export const BINANCE_PAY_QR_SRC = '/images/binance-pay-qr.png';

export function bindBinanceQrImage(img: HTMLImageElement | null, fallback: HTMLElement | null): void {
  if (!img) return;
  const showFallback = () => {
    img.hidden = true;
    if (fallback) fallback.hidden = false;
  };
  const showImage = () => {
    img.hidden = false;
    if (fallback) fallback.hidden = true;
  };

  img.addEventListener('error', showFallback);
  img.addEventListener('load', showImage);
  if (img.complete) {
    if (img.naturalWidth > 0) showImage();
    else showFallback();
  }
}

export async function copyTextWithFeedback(
  text: string,
  button: HTMLButtonElement | null,
  options?: { copiedLabel?: string; defaultLabel?: string; fallbackLabel?: string }
): Promise<boolean> {
  const defaultLabel = options?.defaultLabel ?? button?.textContent ?? 'Copiar';
  const copiedLabel = options?.copiedLabel ?? 'Copiado';
  try {
    await navigator.clipboard.writeText(text);
    if (button) {
      button.textContent = copiedLabel;
      setTimeout(() => {
        if (button.isConnected) button.textContent = defaultLabel;
      }, 1800);
    }
    return true;
  } catch {
    if (button) {
      button.textContent = options?.fallbackLabel ?? text;
    }
    return false;
  }
}

export async function copyBinancePayId(button: HTMLButtonElement | null): Promise<boolean> {
  return copyTextWithFeedback(BINANCE_PAY_ID, button, {
    copiedLabel: 'ID copiado',
    defaultLabel: 'Copiar ID',
    fallbackLabel: `ID: ${BINANCE_PAY_ID}`
  });
}
