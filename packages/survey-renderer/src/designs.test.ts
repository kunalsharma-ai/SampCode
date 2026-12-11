import { describe, expect, it } from 'vitest';
import { themeSchema } from '@zapx/survey-schema';
import { THEME_CATEGORIES, THEME_PRESETS, themeCss, themeWarnings } from './index.js';

describe('design library', () => {
  it('has at least 30 designs, each valid and readable (WCAG AA)', () => {
    const entries = Object.entries(THEME_PRESETS);
    expect(entries.length).toBeGreaterThanOrEqual(30);
    for (const [key, p] of entries) {
      const theme = themeSchema.parse({ ...p.theme, preset: key });
      expect({ key, warnings: themeWarnings(theme) }).toEqual({ key, warnings: [] });
      expect(THEME_CATEGORIES).toContain(p.category);
      expect(themeCss(theme)).toContain('.zx-root');
    }
  });

  it('covers every style family', () => {
    const used = new Set(Object.values(THEME_PRESETS).map((p) => p.category));
    for (const c of THEME_CATEGORIES) expect(used.has(c)).toBe(true);
  });

  it('never lets theme values break out of CSS', () => {
    expect(() => themeSchema.parse({ accent: 'red;}body{display:none' })).toThrow();
    expect(() => themeSchema.parse({ backgroundImage: 'javascript:alert(1)' })).toThrow();
  });
});
