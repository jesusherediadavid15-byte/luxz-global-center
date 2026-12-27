export type ThemeMode = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'lgc-theme';
export const DARK_THEME_COLOR = '#071522';
export const LIGHT_THEME_COLOR = '#eef5fb';

export function normalizeTheme(value: unknown): ThemeMode {
  return value === 'light' ? 'light' : 'dark';
}

export function getNextTheme(current: ThemeMode): ThemeMode {
  return current === 'dark' ? 'light' : 'dark';
}

export function hasStoredTheme(storage?: Pick<Storage, 'getItem'> | null): boolean {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    const value = store?.getItem(THEME_STORAGE_KEY);
    return value === 'dark' || value === 'light';
  } catch {
    return false;
  }
}

export function readStoredTheme(storage?: Pick<Storage, 'getItem'> | null): ThemeMode {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    return normalizeTheme(store?.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'dark';
  }
}

export function saveTheme(
  theme: ThemeMode,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    store?.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors (private mode / blocked storage)
  }
}

export function applyTheme(
  theme: ThemeMode,
  root?: HTMLElement | null,
  metaTheme?: HTMLMetaElement | null
): void {
  const html = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (html) {
    html.setAttribute('data-theme', theme);
  }

  const meta =
    metaTheme !== undefined
      ? metaTheme
      : typeof document !== 'undefined'
        ? document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
        : null;
  if (meta) {
    meta.setAttribute('content', theme === 'light' ? LIGHT_THEME_COLOR : DARK_THEME_COLOR);
  }
}

export function updateThemeButton(button: HTMLButtonElement | null, theme: ThemeMode): void {
  if (!button) return;
  const isDark = theme === 'dark';
  const nextLabel = isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
  button.textContent = isDark ? '☀️' : '🌙';
  button.setAttribute('aria-pressed', String(isDark));
  button.setAttribute('aria-label', nextLabel);
  button.setAttribute('title', nextLabel);
}

export function applyDefaultSiteTheme(
  defaultTheme: ThemeMode,
  buttonId = 'themeToggle',
  storage?: Pick<Storage, 'getItem'> | null
): ThemeMode {
  if (hasStoredTheme(storage)) {
    return readStoredTheme(storage);
  }

  const normalized = normalizeTheme(defaultTheme);
  applyTheme(normalized);
  if (typeof document !== 'undefined') {
    const button = document.getElementById(buttonId) as HTMLButtonElement | null;
    updateThemeButton(button, normalized);
  }
  return normalized;
}

export function initThemeToggle(buttonId = 'themeToggle'): ThemeMode {
  const initial = readStoredTheme();
  applyTheme(initial);

  if (typeof document === 'undefined') return initial;
  const button = document.getElementById(buttonId) as HTMLButtonElement | null;
  updateThemeButton(button, initial);

  button?.addEventListener('click', () => {
    const attr = document.documentElement.getAttribute('data-theme');
    const current = attr === 'light' || attr === 'dark' ? attr : initial;
    const next = getNextTheme(current);
    applyTheme(next);
    saveTheme(next);
    updateThemeButton(button, next);
  });

  return initial;
}
