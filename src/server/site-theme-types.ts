export type SiteThemeMode = 'dark' | 'light';
export type SiteBackgroundType = 'default' | 'color' | 'image';

export type SiteThemeConfig = {
  defaultTheme: SiteThemeMode;
  backgroundType: SiteBackgroundType;
  backgroundColor: string | null;
  backgroundImageUrl: string | null;
  backgroundOverlay: number;
  snowEnabled: boolean;
  updatedAt: string | null;
};

export type DetectedImageFormat = {
  contentType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif';
  ext: 'jpg' | 'png' | 'webp' | 'avif';
};

export const SITE_BACKGROUNDS_BUCKET = 'site-backgrounds';
export const MAX_BACKGROUND_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_BACKGROUND_URL_LENGTH = 500;
const DEFAULT_OVERLAY = 0.55;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const UNSAFE_CSS_URL_CHARS = /[\s'"()\\\x00-\x1f\x7f]/;
const ALLOWED_AVIF_BRANDS = new Set(['avif', 'avis', 'mif1']);

export const DEFAULT_SITE_THEME: SiteThemeConfig = {
  defaultTheme: 'dark',
  backgroundType: 'default',
  backgroundColor: null,
  backgroundImageUrl: null,
  backgroundOverlay: DEFAULT_OVERLAY,
  snowEnabled: true,
  updatedAt: null
};

export function isSiteThemeMode(value: unknown): value is SiteThemeMode {
  return value === 'dark' || value === 'light';
}

export function isSiteBackgroundType(value: unknown): value is SiteBackgroundType {
  return value === 'default' || value === 'color' || value === 'image';
}

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_PATTERN.test(value.trim());
}

export function normalizeHexColor(value: unknown): string | null {
  if (!isValidHexColor(value)) return null;
  return value.trim().toLowerCase();
}

export function normalizeBackgroundImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_BACKGROUND_URL_LENGTH) return null;
  if (UNSAFE_CSS_URL_CHARS.test(trimmed)) return null;

  if (trimmed.startsWith('/images/')) {
    if (trimmed.includes('..')) return null;
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function clampBackgroundOverlay(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_OVERLAY;
  const clamped = Math.min(0.9, Math.max(0, num));
  return Math.round(clamped * 100) / 100;
}

export function normalizeSiteThemeRow(row: unknown): SiteThemeConfig {
  if (!row || typeof row !== 'object') {
    return { ...DEFAULT_SITE_THEME };
  }
  const record = row as Record<string, unknown>;
  const defaultTheme: SiteThemeMode = isSiteThemeMode(record.default_theme)
    ? record.default_theme
    : DEFAULT_SITE_THEME.defaultTheme;
  const rawBgType = isSiteBackgroundType(record.background_type)
    ? record.background_type
    : 'default';
  const backgroundColor = normalizeHexColor(record.background_color);
  const backgroundImageUrl = normalizeBackgroundImageUrl(record.background_image_url);

  let backgroundType: SiteBackgroundType = rawBgType;
  if (backgroundType === 'color' && !backgroundColor) backgroundType = 'default';
  if (backgroundType === 'image' && !backgroundImageUrl) backgroundType = 'default';

  const backgroundOverlay = clampBackgroundOverlay(record.background_overlay);
  const snowEnabled =
    typeof record.snow_enabled === 'boolean' ? record.snow_enabled : DEFAULT_SITE_THEME.snowEnabled;
  const updatedAt = typeof record.updated_at === 'string' ? record.updated_at : null;

  return {
    defaultTheme,
    backgroundType,
    backgroundColor: backgroundType === 'color' ? backgroundColor : null,
    backgroundImageUrl: backgroundType === 'image' ? backgroundImageUrl : null,
    backgroundOverlay,
    snowEnabled,
    updatedAt
  };
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  if (bytes.length < start + length) return '';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(bytes[start + i] ?? 0);
  }
  return out;
}

export function detectUploadedImageFormat(bytes: Uint8Array): DetectedImageFormat | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { contentType: 'image/png', ext: 'png' };
  }

  // WebP: RIFF....WEBP
  if (readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WEBP') {
    return { contentType: 'image/webp', ext: 'webp' };
  }

  // AVIF (ISO BMFF): ....ftyp(avif|avis|mif1)
  if (readAscii(bytes, 4, 4) === 'ftyp') {
    const brand = readAscii(bytes, 8, 4).toLowerCase();
    if (ALLOWED_AVIF_BRANDS.has(brand)) {
      return { contentType: 'image/avif', ext: 'avif' };
    }
  }

  return null;
}
