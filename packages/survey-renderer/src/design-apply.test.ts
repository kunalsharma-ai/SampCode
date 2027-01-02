import { describe, expect, it } from 'vitest';
import { applyThemePreset, themeSchema } from '@zapx/survey-schema';
import { THEME_PRESETS, themeCss } from './index.js';

/**
 * Issues #242 and #263: a light design from the library showed dark in the preview and the live survey
 * when the viewer's device was in dark mode, because designs followed the respondent's dark mode by
 * default. Every design must now show its own colours everywhere (ADR 0099).
 */
describe('library designs always show their own colours', () => {
  const base = themeSchema.parse({});

  it('applies every design with its exact colours outside any dark-mode media query', () => {
    for (const key of Object.keys(THEME_PRESETS)) {
      const t = applyThemePreset(base, key);
      expect({ key, scheme: t.colorScheme }).toEqual({ key, scheme: 'light' });
      const css = themeCss(t);
      // The palette is set unconditionally on .zx-root, never only inside "not dark".
      expect(css).toContain(`.zx-root{--zx-bg:${t.background};--zx-card:${t.surface};--zx-text:${t.text}`);
      expect(css).not.toContain('prefers-color-scheme:dark');
    }
  });

  it('keeps light designs light and dark designs dark', () => {
    for (const key of ['editorial', 'corporate', 'warm', 'zapx']) {
      expect(themeCss(applyThemePreset(base, key))).toContain('color-scheme:light');
    }
    for (const key of ['midnight', 'carbon', 'luxe']) {
      expect(themeCss(applyThemePreset(base, key))).toContain('color-scheme:dark');
    }
  });

  it('reads the old "auto" value of saved surveys as the design’s own colours', () => {
    const saved = themeSchema.parse({ ...THEME_PRESETS.editorial!.theme, preset: 'editorial', colorScheme: 'auto' });
    expect(saved.colorScheme).toBe('light');
    expect(themeCss(saved)).not.toContain('prefers-color-scheme');
  });

  it('still offers the dark palette when the designer asks for it', () => {
    const t = themeSchema.parse({ colorScheme: 'respondent' });
    expect(themeCss(t)).toContain('@media not all and (prefers-color-scheme:dark)');
  });

  it('keeps logo, labels and header text when a design is switched', () => {
    const current = themeSchema.parse({ headerText: 'ACME', nextLabel: 'Go', preset: 'warm' });
    const t = applyThemePreset(current, 'corporate');
    expect(t).toMatchObject({ headerText: 'ACME', nextLabel: 'Go', preset: 'corporate', colorScheme: 'light' });
  });
});
