import { API_ENDPOINTS } from './api-endpoints';
import { applyDefaultSiteTheme, type ThemeMode } from './theme-toggle';

export type SiteBackgroundType = 'default' | 'color' | 'image';

export type SiteThemePayload = {
  defaultTheme: ThemeMode;
  backgroundType: SiteBackgroundType;
  backgroundColor: string | null;
  backgroundImageUrl: string | null;
  backgroundOverlay: number;
  snowEnabled: boolean;
  updatedAt?: string | null;
};

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const UNSAFE_CSS_URL_CHARS = /[\s'"()\\\x00-\x1f\x7f]/;

export const DEFAULT_SITE_THEME_PAYLOAD: SiteThemePayload = {
  defaultTheme: 'dark',
  backgroundType: 'default',
  backgroundColor: null,
  backgroundImageUrl: null,
  backgroundOverlay: 0.55,
  snowEnabled: true,
  updatedAt: null
};

export function isSafeBackgroundUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (UNSAFE_CSS_URL_CHARS.test(trimmed)) return false;
  if (trimmed.startsWith('/images/')) return !trimmed.includes('..');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function normalizeSiteThemePayload(raw: unknown): SiteThemePayload {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SITE_THEME_PAYLOAD };
  }
  const record = raw as Record<string, unknown>;
  const defaultTheme: ThemeMode = record.defaultTheme === 'light' ? 'light' : 'dark';
  const rawBgType: SiteBackgroundType =
    record.backgroundType === 'color' || record.backgroundType === 'image'
      ? record.backgroundType
      : 'default';

  const color =
    typeof record.backgroundColor === 'string' && HEX_COLOR_PATTERN.test(record.backgroundColor.trim())
      ? record.backgroundColor.trim().toLowerCase()
      : null;
  const imageUrl = isSafeBackgroundUrl(record.backgroundImageUrl)
    ? record.backgroundImageUrl.trim()
    : null;

  let backgroundType: SiteBackgroundType = rawBgType;
  if (backgroundType === 'color' && !color) backgroundType = 'default';
  if (backgroundType === 'image' && !imageUrl) backgroundType = 'default';

  const overlayRaw = Number(record.backgroundOverlay);
  const backgroundOverlay = Number.isFinite(overlayRaw)
    ? Math.round(Math.min(0.9, Math.max(0, overlayRaw)) * 100) / 100
    : DEFAULT_SITE_THEME_PAYLOAD.backgroundOverlay;

  const snowEnabled = typeof record.snowEnabled === 'boolean' ? record.snowEnabled : true;
  const updatedAt = typeof record.updatedAt === 'string' ? record.updatedAt : null;

  return {
    defaultTheme,
    backgroundType,
    backgroundColor: backgroundType === 'color' ? color : null,
    backgroundImageUrl: backgroundType === 'image' ? imageUrl : null,
    backgroundOverlay,
    snowEnabled,
    updatedAt
  };
}

export type ApplySiteThemeOptions = {
  root?: HTMLElement | null;
  respectUserTheme?: boolean;
  storage?: Pick<Storage, 'getItem'> | null;
  buttonId?: string;
};

export function applySiteTheme(
  input: SiteThemePayload,
  options?: ApplySiteThemeOptions
): SiteThemePayload {
  const theme = normalizeSiteThemePayload(input);
  const root = options?.root ?? (typeof document !== 'undefined' ? document.documentElement : null);

  if (root) {
    if (theme.backgroundType === 'color' && theme.backgroundColor) {
      root.setAttribute('data-bg-mode', 'color');
      root.style.setProperty('--site-bg-color', theme.backgroundColor);
      root.style.removeProperty('--site-bg-image');
      root.style.removeProperty('--site-bg-overlay');
    } else if (theme.backgroundType === 'image' && theme.backgroundImageUrl) {
      root.setAttribute('data-bg-mode', 'image');
      root.style.setProperty('--site-bg-image', `url("${theme.backgroundImageUrl}")`);
      root.style.setProperty('--site-bg-overlay', String(theme.backgroundOverlay));
      root.style.removeProperty('--site-bg-color');
    } else {
      root.removeAttribute('data-bg-mode');
      root.style.removeProperty('--site-bg-color');
      root.style.removeProperty('--site-bg-image');
      root.style.removeProperty('--site-bg-overlay');
    }

    if (theme.snowEnabled) {
      root.removeAttribute('data-snow');
    } else {
      root.setAttribute('data-snow', 'off');
    }
  }

  if (options?.respectUserTheme !== false) {
    applyDefaultSiteTheme(theme.defaultTheme, options?.buttonId, options?.storage);
  }

  return theme;
}

export async function loadAndApplySiteTheme(
  fetchImpl: typeof fetch = fetch
): Promise<SiteThemePayload | null> {
  try {
    const response = await fetchImpl(API_ENDPOINTS.siteTheme, { cache: 'no-store' });
    if (!response.ok) return null;
    if (!response.headers.get('content-type')?.includes('application/json')) return null;
    const data = (await response.json()) as unknown;
    return applySiteTheme(normalizeSiteThemePayload(data));
  } catch {
    return null;
  }
}
