import {
  fetchAdminSiteTheme,
  resetAdminSiteTheme,
  saveAdminSiteTheme,
  uploadAdminBackgroundImage
} from './admin-theme-client';
import {
  DEFAULT_SITE_THEME_PAYLOAD,
  applySiteTheme,
  type SiteBackgroundType,
  type SiteThemePayload
} from './site-theme';
import type { ThemeMode } from './theme-toggle';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

export type AdminThemeController = {
  setVisible: (visible: boolean) => void;
  load: () => Promise<void>;
};

export function createAdminThemeController(deps: {
  getAccessToken: () => Promise<string>;
  onThemeUpdated: (theme: SiteThemePayload) => void;
}): AdminThemeController {
  let uploadedImageUrl: string | null = null;
  let bound = false;

  const setStatus = (text: string): void => {
    const el = document.getElementById('adminThemeStatus');
    if (el) el.textContent = text;
  };

  const getControls = () => ({
    section: document.getElementById('adminThemeSection'),
    defaultTheme: document.getElementById('adminDefaultTheme') as HTMLSelectElement | null,
    bgType: document.getElementById('adminBgType') as HTMLSelectElement | null,
    bgColorField: document.getElementById('adminBgColorField'),
    bgColor: document.getElementById('adminBgColor') as HTMLInputElement | null,
    bgImageField: document.getElementById('adminBgImageField'),
    bgFile: document.getElementById('adminBgFile') as HTMLInputElement | null,
    uploadBtn: document.getElementById('adminUploadBgButton') as HTMLButtonElement | null,
    bgPreview: document.getElementById('adminBgPreview') as HTMLImageElement | null,
    bgOverlay: document.getElementById('adminBgOverlay') as HTMLInputElement | null,
    bgOverlayLabel: document.getElementById('adminBgOverlayLabel'),
    snowEnabled: document.getElementById('adminSnowEnabled') as HTMLInputElement | null,
    saveBtn: document.getElementById('adminSaveThemeButton') as HTMLButtonElement | null,
    resetBtn: document.getElementById('adminResetThemeButton') as HTMLButtonElement | null
  });

  function readDraft(): SiteThemePayload {
    const c = getControls();
    const defaultTheme: ThemeMode = c.defaultTheme?.value === 'light' ? 'light' : 'dark';
    const backgroundType: SiteBackgroundType =
      c.bgType?.value === 'color' || c.bgType?.value === 'image' ? c.bgType.value : 'default';
    const overlay = Number(c.bgOverlay?.value ?? 0.55);
    return {
      defaultTheme,
      backgroundType,
      backgroundColor: backgroundType === 'color' ? c.bgColor?.value ?? '#071522' : null,
      backgroundImageUrl: backgroundType === 'image' ? uploadedImageUrl : null,
      backgroundOverlay: Number.isFinite(overlay) ? overlay : 0.55,
      snowEnabled: Boolean(c.snowEnabled?.checked)
    };
  }

  function syncFieldVisibility(): void {
    const c = getControls();
    const type = c.bgType?.value ?? 'default';
    if (c.bgColorField) c.bgColorField.hidden = type !== 'color';
    if (c.bgImageField) c.bgImageField.hidden = type !== 'image';
    if (c.bgOverlayLabel && c.bgOverlay) {
      c.bgOverlayLabel.textContent = `${Math.round(Number(c.bgOverlay.value) * 100)}%`;
    }
    if (c.bgPreview) {
      if (uploadedImageUrl) {
        c.bgPreview.src = uploadedImageUrl;
        c.bgPreview.hidden = false;
      } else {
        c.bgPreview.removeAttribute('src');
        c.bgPreview.hidden = true;
      }
    }
  }

  function writeForm(theme: SiteThemePayload): void {
    const c = getControls();
    uploadedImageUrl = theme.backgroundImageUrl;
    if (c.defaultTheme) c.defaultTheme.value = theme.defaultTheme;
    if (c.bgType) c.bgType.value = theme.backgroundType;
    if (c.bgColor) c.bgColor.value = theme.backgroundColor ?? '#071522';
    if (c.bgOverlay) c.bgOverlay.value = String(theme.backgroundOverlay);
    if (c.snowEnabled) c.snowEnabled.checked = theme.snowEnabled;
    syncFieldVisibility();
  }

  function previewDraft(): void {
    syncFieldVisibility();
    applySiteTheme(readDraft(), { respectUserTheme: false });
  }

  async function load(): Promise<void> {
    const token = await deps.getAccessToken();
    if (!token) return;
    setStatus('Cargando apariencia…');
    const res = await fetchAdminSiteTheme(token);
    if (!res.ok) {
      setStatus(res.message);
      return;
    }
    writeForm(res.theme);
    setStatus('');
  }

  function bindEvents(): void {
    if (bound) return;
    bound = true;
    const c = getControls();

    c.bgType?.addEventListener('change', previewDraft);
    c.bgColor?.addEventListener('input', previewDraft);
    c.bgOverlay?.addEventListener('input', previewDraft);
    c.snowEnabled?.addEventListener('change', previewDraft);

    c.uploadBtn?.addEventListener('click', async () => {
      const file = c.bgFile?.files?.[0];
      if (!file) {
        setStatus('Selecciona una imagen (JPEG, PNG, WebP o AVIF) antes de subir.');
        return;
      }
      if (!ALLOWED_MIME_TYPES.has(file.type)) {
        setStatus('Formato no permitido. Usa JPEG, PNG, WebP o AVIF.');
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setStatus('La imagen supera el tamaño máximo de 5 MB.');
        return;
      }

      const token = await deps.getAccessToken();
      if (!token) {
        setStatus('Inicia sesión para subir una imagen.');
        return;
      }

      const original = c.uploadBtn?.textContent ?? 'Subir imagen';
      if (c.uploadBtn) {
        c.uploadBtn.disabled = true;
        c.uploadBtn.textContent = 'Subiendo…';
      }
      setStatus('Subiendo imagen de fondo…');

      try {
        const res = await uploadAdminBackgroundImage(token, file);
        setStatus(res.message);
        if (res.ok) {
          uploadedImageUrl = res.imageUrl;
          if (c.bgType) c.bgType.value = 'image';
          if (c.bgFile) c.bgFile.value = '';
          previewDraft();
        }
      } finally {
        if (c.uploadBtn) {
          c.uploadBtn.disabled = false;
          c.uploadBtn.textContent = original;
        }
      }
    });

    c.saveBtn?.addEventListener('click', async () => {
      const draft = readDraft();
      if (draft.backgroundType === 'image' && !draft.backgroundImageUrl) {
        setStatus('Primero sube una imagen de fondo antes de guardar.');
        return;
      }

      const token = await deps.getAccessToken();
      if (!token) {
        setStatus('Inicia sesión para guardar la apariencia.');
        return;
      }

      const original = c.saveBtn?.textContent ?? 'Guardar apariencia';
      if (c.saveBtn) {
        c.saveBtn.disabled = true;
        c.saveBtn.textContent = 'Guardando…';
      }
      try {
        const res = await saveAdminSiteTheme(token, draft);
        setStatus(res.message);
        if (res.ok) {
          writeForm(res.theme);
          deps.onThemeUpdated(res.theme);
        }
      } finally {
        if (c.saveBtn) {
          c.saveBtn.disabled = false;
          c.saveBtn.textContent = original;
        }
      }
    });

    c.resetBtn?.addEventListener('click', async () => {
      if (!confirm('¿Restaurar el tema y fondo predeterminados para todo el sitio?')) return;
      const token = await deps.getAccessToken();
      if (!token) return;

      const original = c.resetBtn?.textContent ?? 'Restaurar predeterminado';
      if (c.resetBtn) {
        c.resetBtn.disabled = true;
        c.resetBtn.textContent = 'Restaurando…';
      }
      try {
        const res = await resetAdminSiteTheme(token);
        setStatus(res.message);
        if (res.ok) {
          writeForm(res.theme);
          deps.onThemeUpdated(res.theme);
        }
      } finally {
        if (c.resetBtn) {
          c.resetBtn.disabled = false;
          c.resetBtn.textContent = original;
        }
      }
    });
  }

  function setVisible(visible: boolean): void {
    const { section } = getControls();
    if (!section) return;
    section.hidden = !visible;
    if (visible) bindEvents();
    else writeForm({ ...DEFAULT_SITE_THEME_PAYLOAD });
  }

  return { setVisible, load };
}
