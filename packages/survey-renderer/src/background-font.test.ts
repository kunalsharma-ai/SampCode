// Background picture options and the survey font list (ADR 0068).
import { describe, expect, it } from 'vitest';
import { THEME_FONTS, THEME_HOSTED_FONTS, THEME_STYLE_FONTS, applyThemePreset, themeSchema } from '@zapx/survey-schema';
import { SURVEY_FONTS, backgroundImageCss, fontFaceCss, fontStack, hostedFontFiles, themeCss, themeWarnings } from './index.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('background picture', () => {
  it('defaults keep the old look: fill the page with a 55-75 % wash', () => {
    const t = themeSchema.parse({ backgroundStyle: 'image', backgroundImage: PNG, background: '#ffffff' });
    expect(t.backgroundFit).toBe('cover');
    expect(t.backgroundOverlay).toBe(65);
    const css = backgroundImageCss(t);
    expect(css).toContain('rgba(255,255,255,0.55)');
    expect(css).toContain('rgba(255,255,255,0.75)');
    expect(css).toContain('center/cover fixed no-repeat');
    expect(themeCss(t)).toContain(PNG);
  });

  it('places the picture by fit and drops the wash at 0 %', () => {
    const base = { backgroundStyle: 'image', backgroundImage: PNG } as const;
    expect(backgroundImageCss(themeSchema.parse({ ...base, backgroundFit: 'contain' }))).toContain('center/contain fixed no-repeat');
    expect(backgroundImageCss(themeSchema.parse({ ...base, backgroundFit: 'repeat' }))).toContain('top left/auto repeat');
    expect(backgroundImageCss(themeSchema.parse({ ...base, backgroundFit: 'center' }))).toContain('center/auto fixed no-repeat');
    const clear = backgroundImageCss(themeSchema.parse({ ...base, backgroundOverlay: 0 }));
    expect(clear).not.toContain('linear-gradient');
    expect(clear.startsWith(`url("${PNG}")`)).toBe(true);
  });

  it('refuses bad fit and wash values', () => {
    expect(() => themeSchema.parse({ backgroundFit: 'url(x)' })).toThrow();
    expect(() => themeSchema.parse({ backgroundOverlay: 95 })).toThrow();
    expect(() => themeSchema.parse({ backgroundOverlay: -1 })).toThrow();
  });

  it('warns when the wash is too light to read the title on', () => {
    const t = themeSchema.parse({ backgroundStyle: 'image', backgroundImage: PNG, backgroundOverlay: 10 });
    expect(themeWarnings(t).join(' ')).toMatch(/background picture/);
    expect(themeWarnings({ ...t, backgroundOverlay: 65 }).join(' ')).not.toMatch(/background picture/);
  });

  it('is kept, with its fit and wash, when a library design is applied', () => {
    const t = themeSchema.parse({
      backgroundStyle: 'image',
      backgroundImage: PNG,
      backgroundFit: 'center',
      backgroundOverlay: 80,
      logo: PNG,
    });
    const next = applyThemePreset(t, 'forest');
    expect(next.preset).toBe('forest');
    expect(next).toMatchObject({
      backgroundStyle: 'image',
      backgroundImage: PNG,
      backgroundFit: 'center',
      backgroundOverlay: 80,
      logo: PNG,
    });
  });

  it('is not brought back by a design switch once the picture is switched off', () => {
    const t = themeSchema.parse({ backgroundStyle: 'solid', backgroundImage: PNG });
    expect(applyThemePreset(t, 'forest').backgroundStyle).not.toBe('image');
  });
});

describe('survey fonts', () => {
  it('has a label and stack for every font, and font files for every hosted font', () => {
    for (const f of THEME_FONTS) {
      expect(SURVEY_FONTS[f].label).toBeTruthy();
      expect(fontStack(f)).toBe(SURVEY_FONTS[f].stack);
    }
    for (const f of THEME_HOSTED_FONTS) expect(SURVEY_FONTS[f].files?.length).toBeGreaterThan(0);
  });

  it('serves hosted fonts from the own site only, and only the chosen one', () => {
    const css = themeCss(themeSchema.parse({ font: 'inter' }));
    expect(css).toContain('@font-face{font-family:"SC Inter"');
    expect(css).toContain('url("/survey-fonts/inter-latin-wght-normal.woff2")');
    expect(css).toContain('font-display:swap');
    expect(css).not.toMatch(/https?:|googleapis|Roboto"/);
    expect(css).toContain('font-family:"SC Inter",');
    expect(fontFaceCss('arial')).toBe('');
    expect(themeCss(themeSchema.parse({ font: 'arial' }))).not.toContain('@font-face');
  });

  it('lists latin and latin-ext files for every hosted font (copy-fonts.mjs fails the build if one is missing)', () => {
    const files = hostedFontFiles();
    expect(files.length).toBe(24);
    for (const f of files) expect(f).toMatch(/^[a-z0-9-]+-latin(-ext)?-(wght|400|700)-normal\.woff2$/);
  });

  it('keeps a named font across design switches, but lets a design set the style font', () => {
    expect(applyThemePreset(themeSchema.parse({ font: 'roboto' }), 'forest').font).toBe('roboto');
    expect(applyThemePreset(themeSchema.parse({ font: 'georgia' }), 'carbon').font).toBe('georgia');
    const styled = applyThemePreset(themeSchema.parse({ font: 'system' }), 'academic');
    expect(styled.font).toBe('slab');
    expect(THEME_STYLE_FONTS).toContain(styled.font);
  });

  it('keeps older surveys valid (style fonts unchanged)', () => {
    for (const f of THEME_STYLE_FONTS) expect(themeSchema.parse({ font: f }).font).toBe(f);
    expect(() => themeSchema.parse({ font: 'comic-sans' })).toThrow();
  });
});
