import { describe, expect, it } from 'vitest';
import {
  DARK_THEME_COLOR,
  LIGHT_THEME_COLOR,
  THEME_STORAGE_KEY,
  applyTheme,
  getNextTheme,
  normalizeTheme,
  readStoredTheme,
  saveTheme
} from '../public/theme-toggle.ts';

describe('theme toggle helper', () => {
  it('defaults unknown values to dark mode and toggles cleanly', () => {
    expect(normalizeTheme(undefined)).toBe('dark');
    expect(normalizeTheme('sepia')).toBe('dark');
    expect(normalizeTheme('light')).toBe('light');
    expect(getNextTheme('dark')).toBe('light');
    expect(getNextTheme('light')).toBe('dark');
  });

  it('reads and saves theme safely even if storage throws', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      }
    };

    expect(readStoredTheme(storage)).toBe('dark');
    saveTheme('light', storage);
    expect(store.get(THEME_STORAGE_KEY)).toBe('light');
    expect(readStoredTheme(storage)).toBe('light');

    const brokenStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      }
    };
    expect(readStoredTheme(brokenStorage)).toBe('dark');
    expect(() => saveTheme('light', brokenStorage)).not.toThrow();
  });

  it('applies data-theme attribute and updates theme-color metadata', () => {
    const attrs = new Map<string, string>();
    const root = {
      setAttribute: (name: string, value: string) => {
        attrs.set(name, value);
      }
    } as unknown as HTMLElement;

    const metaAttrs = new Map<string, string>();
    const meta = {
      setAttribute: (name: string, value: string) => {
        metaAttrs.set(name, value);
      }
    } as unknown as HTMLMetaElement;

    applyTheme('light', root, meta);
    expect(attrs.get('data-theme')).toBe('light');
    expect(metaAttrs.get('content')).toBe(LIGHT_THEME_COLOR);

    applyTheme('dark', root, meta);
    expect(attrs.get('data-theme')).toBe('dark');
    expect(metaAttrs.get('content')).toBe(DARK_THEME_COLOR);
  });
});
