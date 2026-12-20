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

export async function copyBinancePayId(button: HTMLButtonElement | null): Promise<boolean> {
  const original = button?.textContent ?? '';
  try {
    await navigator.clipboard.writeText(BINANCE_PAY_ID);
    if (button) {
      button.textContent = 'ID copiado';
      setTimeout(() => {
        if (button.isConnected) button.textContent = original || 'Copiar ID';
      }, 1800);
    }
    return true;
  } catch {
    if (button) {
      button.textContent = `ID: ${BINANCE_PAY_ID}`;
    }
    return false;
  }
}
