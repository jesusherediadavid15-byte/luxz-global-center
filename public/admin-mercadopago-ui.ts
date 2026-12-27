import {
  fetchAdminMercadoPagoConfig,
  saveAdminMercadoPagoConfig,
  type MercadoPagoPublicConfig
} from './mercadopago-client';

export type AdminMercadoPagoController = {
  setVisible: (visible: boolean) => void;
  load: () => Promise<void>;
};

export function createAdminMercadoPagoController(deps: {
  getAccessToken: () => Promise<string>;
  onConfigUpdated: (config: MercadoPagoPublicConfig) => void;
}): AdminMercadoPagoController {
  let bound = false;

  const setStatus = (text: string): void => {
    const el = document.getElementById('adminMpStatus');
    if (el) el.textContent = text;
  };

  const getControls = () => ({
    section: document.getElementById('adminMpSection'),
    cvu: document.getElementById('adminMpCvu') as HTMLInputElement | null,
    alias: document.getElementById('adminMpAlias') as HTMLInputElement | null,
    holder: document.getElementById('adminMpHolder') as HTMLInputElement | null,
    note: document.getElementById('adminMpNote') as HTMLInputElement | null,
    saveBtn: document.getElementById('adminSaveMpButton') as HTMLButtonElement | null
  });

  function writeForm(config: MercadoPagoPublicConfig): void {
    const c = getControls();
    if (c.cvu) c.cvu.value = config.cvu ?? '';
    if (c.alias) c.alias.value = config.alias ?? '';
    if (c.holder) c.holder.value = config.holder ?? '';
    if (c.note) c.note.value = config.note ?? '';
  }

  async function load(): Promise<void> {
    const token = await deps.getAccessToken();
    if (!token) return;
    setStatus('Cargando datos de Mercado Pago…');
    const res = await fetchAdminMercadoPagoConfig(token);
    if (!res.ok) {
      setStatus(res.message);
      return;
    }
    writeForm(res.config);
    setStatus(res.config.configured ? 'Mercado Pago configurado.' : 'Agrega tu CVU o Alias.');
  }

  function bindEvents(): void {
    if (bound) return;
    bound = true;
    const c = getControls();

    c.saveBtn?.addEventListener('click', async () => {
      const token = await deps.getAccessToken();
      if (!token) {
        setStatus('Inicia sesión para guardar.');
        return;
      }

      const original = c.saveBtn?.textContent ?? 'Guardar Mercado Pago';
      if (c.saveBtn) {
        c.saveBtn.disabled = true;
        c.saveBtn.textContent = 'Guardando…';
      }
      try {
        const res = await saveAdminMercadoPagoConfig(token, {
          cvu: c.cvu?.value ?? '',
          alias: c.alias?.value ?? '',
          holder: c.holder?.value ?? '',
          note: c.note?.value ?? ''
        });
        setStatus(res.message);
        if (res.ok) {
          writeForm(res.config);
          deps.onConfigUpdated(res.config);
        }
      } finally {
        if (c.saveBtn) {
          c.saveBtn.disabled = false;
          c.saveBtn.textContent = original;
        }
      }
    });
  }

  function setVisible(visible: boolean): void {
    const { section } = getControls();
    if (!section) return;
    section.hidden = !visible;
    if (visible) bindEvents();
  }

  return { setVisible, load };
}
