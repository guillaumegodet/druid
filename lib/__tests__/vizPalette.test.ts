import { readFileSync } from 'fs';
import { resolve } from 'path';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetVizThemeCache, VIZ_DARK, VIZ_LIGHT, vizTheme } from '../../components/dashboard/palette';

// Custom properties of styles/tokens.css, var() references resolved: what getComputedStyle returns.
function tokens(): Record<string, string> {
  const css = readFileSync(resolve(__dirname, '../../styles/tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const raw: Record<string, string> = {};
  for (const m of css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) raw[m[1]] = m[2].trim();
  const value = (name: string): string => {
    const v = raw[name] ?? '';
    const ref = /^var\((--[\w-]+)\)$/.exec(v);
    return ref ? value(ref[1]) : v;
  };
  return Object.fromEntries(Object.keys(raw).map((k) => [k, value(k)]));
}

describe('vizTheme', () => {
  beforeEach(() => resetVizThemeCache());

  it('reads the chrome inks of styles/tokens.css, equal to the fallback constants', () => {
    const t = tokens();
    const read = (name: string) => t[name] ?? '';
    expect(vizTheme('light', read)).toEqual(VIZ_LIGHT);
    expect(vizTheme('dark', read)).toEqual(VIZ_DARK);
  });

  it('keeps the categorical series and takes the chrome from the stylesheet', () => {
    const theme = vizTheme('dark', () => '#010203');
    expect(theme.series).toEqual(VIZ_DARK.series);
    expect(theme.seqRamp).toEqual(VIZ_DARK.seqRamp);
    expect([theme.ink, theme.inkSecondary, theme.inkMuted, theme.grid, theme.axis]).toEqual(Array(5).fill('#010203'));
    // Cached per mode: same object on the next call
    expect(vizTheme('dark', () => '')).toBe(theme);
  });

  it('falls back to the constants without caching them while the stylesheet is missing', () => {
    expect(vizTheme('light', () => '')).toBe(VIZ_LIGHT);
    expect(vizTheme('light', () => '#010203').ink).toBe('#010203');
  });
});
