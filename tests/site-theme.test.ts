import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SITE_THEME,
  MAX_BACKGROUND_IMAGE_BYTES,
  clampBackgroundOverlay,
  detectUploadedImageFormat,
  isValidHexColor,
  normalizeBackgroundImageUrl
} from '../src/server/site-theme-types.ts';
import {
  clearSiteThemeCache,
  handleAdminSiteThemeRequest,
  handlePublicSiteThemeRequest,
  type AdminSiteThemeDeps,
  type SiteThemeEnv
} from '../src/server/site-theme-service.ts';
import { clearMemoryRateLimits } from '../src/server/rate-limiter.ts';
import { applySiteTheme, isSafeBackgroundUrl } from '../public/site-theme.ts';
import {
  THEME_STORAGE_KEY,
  applyDefaultSiteTheme
} from '../public/theme-toggle.ts';

const configuredEnv: SiteThemeEnv = {
  supabase: {
    url: 'https://example.supabase.co',
    publishableKey: 'pub-key',
    serviceRoleKey: 'srv-key'
  },
  originEnv: { URL: 'https://luxz.example' }
};

function makeAdminDeps(overrides: Partial<AdminSiteThemeDeps> = {}): AdminSiteThemeDeps {
  return {
    verifyUserToken: vi.fn(async () => ({ id: 'user-1', email: 'admin@luxz.example' })),
    getRole: vi.fn(async () => 'admin' as const),
    fetchTheme: vi.fn(async () => ({ ...DEFAULT_SITE_THEME })),
    saveTheme: vi.fn(async (_cfg, input) => ({
      defaultTheme: input.defaultTheme,
      backgroundType: input.backgroundType,
      backgroundColor: input.backgroundColor,
      backgroundImageUrl: input.backgroundImageUrl,
      backgroundOverlay: input.backgroundOverlay,
      snowEnabled: input.snowEnabled,
      updatedAt: '2026-12-26T22:00:00.000Z'
    })),
    uploadBackground: vi.fn(async () => ({
      objectPath: 'bg-123.png',
      publicUrl: 'https://example.supabase.co/storage/v1/object/public/site-backgrounds/bg-123.png'
    })),
    recordAudit: vi.fn(async () => undefined),
    invalidateCache: vi.fn(async () => undefined),
    ...overrides
  };
}

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d
]);
const JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01
]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50
]);
const AVIF_BYTES = new Uint8Array([
  0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66
]);
const SVG_BYTES = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

function createFakeElement() {
  const attrs = new Map<string, string>();
  const styles = new Map<string, string>();
  return {
    attrs,
    styles,
    element: {
      setAttribute: (name: string, value: string) => attrs.set(name, value),
      removeAttribute: (name: string) => attrs.delete(name),
      getAttribute: (name: string) => attrs.get(name) ?? null,
      style: {
        setProperty: (name: string, value: string) => styles.set(name, value),
        removeProperty: (name: string) => styles.delete(name)
      }
    } as unknown as HTMLElement
  };
}

describe('site theme validators', () => {
  it('validates hex colors, safe image URLs, and overlay bounds', () => {
    expect(isValidHexColor('#071522')).toBe(true);
    expect(isValidHexColor('#AABBCC')).toBe(true);
    expect(isValidHexColor('#123')).toBe(false);
    expect(isValidHexColor('red')).toBe(false);

    expect(normalizeBackgroundImageUrl('https://cdn.example.com/bg.png')).toBe(
      'https://cdn.example.com/bg.png'
    );
    expect(normalizeBackgroundImageUrl('/images/bg.webp')).toBe('/images/bg.webp');
    expect(normalizeBackgroundImageUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeBackgroundImageUrl('http://insecure.example.com/bg.png')).toBeNull();
    expect(normalizeBackgroundImageUrl('https://cdn.example.com/bg.png");background:red')).toBeNull();
    expect(normalizeBackgroundImageUrl('/images/../secret.png')).toBeNull();
    expect(isSafeBackgroundUrl('https://cdn.example.com/bg.png"')).toBe(false);

    expect(clampBackgroundOverlay(-1)).toBe(0);
    expect(clampBackgroundOverlay(1.5)).toBe(0.9);
    expect(clampBackgroundOverlay(0.456)).toBe(0.46);
    expect(clampBackgroundOverlay('invalid')).toBe(0.55);
  });

  it('detects allowed raster image formats by magic bytes and rejects SVG/HTML', () => {
    expect(detectUploadedImageFormat(JPEG_BYTES)).toEqual({
      contentType: 'image/jpeg',
      ext: 'jpg'
    });
    expect(detectUploadedImageFormat(PNG_BYTES)).toEqual({
      contentType: 'image/png',
      ext: 'png'
    });
    expect(detectUploadedImageFormat(WEBP_BYTES)).toEqual({
      contentType: 'image/webp',
      ext: 'webp'
    });
    expect(detectUploadedImageFormat(AVIF_BYTES)).toEqual({
      contentType: 'image/avif',
      ext: 'avif'
    });
    expect(detectUploadedImageFormat(SVG_BYTES)).toBeNull();
    expect(detectUploadedImageFormat(new TextEncoder().encode('<html>hi</html>'))).toBeNull();
  });
});

describe('public site theme service', () => {
  beforeEach(() => {
    clearSiteThemeCache();
  });

  it('returns default theme with no-store when Supabase is unconfigured', async () => {
    const res = await handlePublicSiteThemeRequest({ httpMethod: 'GET' }, { supabase: null });
    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('no-store');
    expect(JSON.parse(res.body)).toEqual(DEFAULT_SITE_THEME);
  });

  it('returns configured theme with public cache headers and rejects non-GET', async () => {
    const postRes = await handlePublicSiteThemeRequest({ httpMethod: 'POST' }, configuredEnv);
    expect(postRes.statusCode).toBe(405);

    const fetchTheme = vi.fn(async () => ({
      ...DEFAULT_SITE_THEME,
      defaultTheme: 'light' as const,
      backgroundType: 'color' as const,
      backgroundColor: '#112233'
    }));
    const res = await handlePublicSiteThemeRequest(
      { httpMethod: 'GET' },
      configuredEnv,
      { fetchTheme }
    );
    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('public, max-age=60, s-maxage=60');
    expect(JSON.parse(res.body)).toMatchObject({
      defaultTheme: 'light',
      backgroundType: 'color',
      backgroundColor: '#112233'
    });
  });

  it('returns 502 on unexpected upstream error instead of a fake success', async () => {
    const fetchTheme = vi.fn(async () => {
      throw new Error('supabase down');
    });
    const res = await handlePublicSiteThemeRequest(
      { httpMethod: 'GET' },
      configuredEnv,
      { fetchTheme }
    );
    expect(res.statusCode).toBe(502);
    expect(res.headers['Cache-Control']).toBe('no-store');
  });
});

describe('admin site theme service', () => {
  beforeEach(() => {
    clearSiteThemeCache();
    clearMemoryRateLimits();
  });

  it('enforces auth, origin, and admin/owner role checks', async () => {
    const deps = makeAdminDeps();

    const badOrigin = await handleAdminSiteThemeRequest(
      {
        httpMethod: 'POST',
        headers: { origin: 'https://evil.example', host: 'luxz.example', authorization: 'Bearer tok' },
        body: '{}'
      },
      configuredEnv,
      deps
    );
    expect(badOrigin.statusCode).toBe(403);

    const unauth = await handleAdminSiteThemeRequest(
      { httpMethod: 'GET', headers: { host: 'luxz.example' } },
      configuredEnv,
      deps
    );
    expect(unauth.statusCode).toBe(401);

    const nonAdmin = await handleAdminSiteThemeRequest(
      { httpMethod: 'GET', headers: { host: 'luxz.example', authorization: 'Bearer tok' } },
      configuredEnv,
      makeAdminDeps({ getRole: vi.fn(async () => null) })
    );
    expect(nonAdmin.statusCode).toBe(403);

    const adminOk = await handleAdminSiteThemeRequest(
      { httpMethod: 'GET', headers: { host: 'luxz.example', authorization: 'Bearer tok' } },
      configuredEnv,
      deps
    );
    expect(adminOk.statusCode).toBe(200);
  });

  it('allows admin and owner to save and reset theme with audit and cache invalidation', async () => {
    const deps = makeAdminDeps();
    const saveRes = await handleAdminSiteThemeRequest(
      {
        httpMethod: 'POST',
        headers: {
          host: 'luxz.example',
          origin: 'https://luxz.example',
          authorization: 'Bearer tok'
        },
        body: JSON.stringify({
          action: 'save_theme',
          defaultTheme: 'light',
          backgroundType: 'image',
          backgroundImageUrl: 'https://example.supabase.co/storage/v1/object/public/site-backgrounds/bg.png',
          backgroundOverlay: 0.4,
          snowEnabled: false
        })
      },
      configuredEnv,
      deps
    );

    expect(saveRes.statusCode).toBe(200);
    expect(deps.saveTheme).toHaveBeenCalledTimes(1);
    expect(deps.recordAudit).toHaveBeenCalledWith(
      configuredEnv.supabase,
      expect.objectContaining({ action: 'update_site_theme' })
    );
    expect(deps.invalidateCache).toHaveBeenCalledTimes(1);

    const resetRes = await handleAdminSiteThemeRequest(
      {
        httpMethod: 'POST',
        headers: {
          host: 'luxz.example',
          origin: 'https://luxz.example',
          authorization: 'Bearer tok'
        },
        body: JSON.stringify({ action: 'reset_theme' })
      },
      configuredEnv,
      makeAdminDeps({ getRole: vi.fn(async () => 'owner' as const) })
    );
    expect(resetRes.statusCode).toBe(200);
    expect(JSON.parse(resetRes.body).theme.backgroundType).toBe('default');
  });

  it('validates uploaded background images (format, size) and returns Storage URL', async () => {
    const deps = makeAdminDeps();
    const headers = {
      host: 'luxz.example',
      origin: 'https://luxz.example',
      authorization: 'Bearer tok'
    };

    const badFormat = await handleAdminSiteThemeRequest(
      {
        httpMethod: 'POST',
        headers,
        uploadedFile: { name: 'evil.svg', type: 'image/svg+xml', bytes: SVG_BYTES }
      },
      configuredEnv,
      deps
    );
    expect(badFormat.statusCode).toBe(400);
    expect(deps.uploadBackground).not.toHaveBeenCalled();

    const tooLarge = await handleAdminSiteThemeRequest(
      {
        httpMethod: 'POST',
        headers,
        uploadedFile: {
          name: 'big.png',
          type: 'image/png',
          bytes: new Uint8Array(MAX_BACKGROUND_IMAGE_BYTES + 1)
        }
      },
      configuredEnv,
      deps
    );
    expect(tooLarge.statusCode).toBe(413);

    const uploaded = await handleAdminSiteThemeRequest(
      {
        httpMethod: 'POST',
        headers,
        uploadedFile: { name: 'bg.png', type: 'image/png', bytes: PNG_BYTES }
      },
      configuredEnv,
      deps
    );
    expect(uploaded.statusCode).toBe(200);
    expect(deps.uploadBackground).toHaveBeenCalledTimes(1);
    expect(JSON.parse(uploaded.body).imageUrl).toContain('/storage/v1/object/public/site-backgrounds/');
  });

  it('rate-limits admin theme mutations with 429', async () => {
    const deps = makeAdminDeps({
      rateLimit: vi.fn(async () => ({
        allowed: false,
        remaining: 0,
        retryAfterSeconds: 45,
        backend: 'memory' as const
      }))
    });

    const res = await handleAdminSiteThemeRequest(
      {
        httpMethod: 'POST',
        headers: { host: 'luxz.example', origin: 'https://luxz.example', authorization: 'Bearer tok' },
        body: JSON.stringify({ action: 'reset_theme' })
      },
      configuredEnv,
      deps
    );
    expect(res.statusCode).toBe(429);
    expect(res.headers['Retry-After']).toBe('45');
  });
});

describe('frontend site theme application', () => {
  it('applies background color, image, overlay, snow, and blocks unsafe URLs', () => {
    const fake = createFakeElement();

    applySiteTheme(
      {
        defaultTheme: 'dark',
        backgroundType: 'image',
        backgroundColor: null,
        backgroundImageUrl: 'https://example.supabase.co/storage/v1/object/public/site-backgrounds/bg.webp',
        backgroundOverlay: 0.4,
        snowEnabled: false
      },
      { root: fake.element, respectUserTheme: false }
    );
    expect(fake.attrs.get('data-bg-mode')).toBe('image');
    expect(fake.styles.get('--site-bg-image')).toBe(
      'url("https://example.supabase.co/storage/v1/object/public/site-backgrounds/bg.webp")'
    );
    expect(fake.styles.get('--site-bg-overlay')).toBe('0.4');
    expect(fake.attrs.get('data-snow')).toBe('off');

    applySiteTheme(
      {
        defaultTheme: 'dark',
        backgroundType: 'image',
        backgroundColor: null,
        backgroundImageUrl: 'javascript:alert(1)',
        backgroundOverlay: 0.5,
        snowEnabled: true
      },
      { root: fake.element, respectUserTheme: false }
    );
    expect(fake.attrs.get('data-bg-mode')).toBeUndefined();
    expect(fake.styles.get('--site-bg-image')).toBeUndefined();
    expect(fake.attrs.get('data-snow')).toBeUndefined();
  });

  it('respects visitor stored theme when applying default site theme', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null
    };

    expect(applyDefaultSiteTheme('light', 'themeToggle', storage)).toBe('light');

    store.set(THEME_STORAGE_KEY, 'dark');
    expect(applyDefaultSiteTheme('light', 'themeToggle', storage)).toBe('dark');
  });
});
