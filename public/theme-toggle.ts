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

export function initThemeToggle(buttonId = 'themeToggle'): ThemeMode {
  const initial = readStoredTheme();
  applyTheme(initial);

  if (typeof document === 'undefined') return initial;
  const button = document.getElementById(buttonId) as HTMLButtonElement | null;
  updateThemeButton(button, initial);

  let current: ThemeMode = initial;
  button?.addEventListener('click', () => {
    current = getNextTheme(current);
    applyTheme(current);
    saveTheme(current);
    updateThemeButton(button, current);
  });

  return initial;
}
