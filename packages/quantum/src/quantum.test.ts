import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APPEARANCE,
  PRESET_LIST,
  PRESETS,
  SIGNATURE_PRESET_IDS,
  THEME_BOOT_SCRIPT,
  buildThemeCache,
  contrast,
  contrastReport,
  ensureContrast,
  mix,
  resolveTheme,
  sanitizeAppearance,
  validateAppearance,
  appearanceFor,
  type Appearance,
} from './index';

const env = { prefersDark: true, prefersReducedMotion: false };

describe('colour helpers', () => {
  it('measures WCAG contrast', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5);
  });
  it('mixes and corrects towards the readable side', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    const fixed = ensureContrast('#3a3a3a', ['#111111'], 4.5);
    expect(contrast(fixed, '#111111')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('every preset meets its contrast promises', () => {
  const variants: Array<[string, Partial<Appearance>]> = [
    ['dark', { mode: 'dark' }],
    ['light', { mode: 'light' }],
    ['dark, high contrast', { mode: 'dark', highContrast: true }],
    ['light, high contrast', { mode: 'light', highContrast: true }],
    ['dark, full gradient', { mode: 'dark', gradient: 100 }],
    ['light, full gradient', { mode: 'light', gradient: 100 }],
  ];
  for (const preset of PRESET_LIST) {
    for (const [label, patch] of variants) {
      it(`${preset.name} (${label})`, () => {
        const a = { ...DEFAULT_APPEARANCE, preset: preset.id, ...patch };
        const report = contrastReport(resolveTheme(a, env), a.highContrast);
        const failing = report.filter((c) => !c.passes);
        expect(failing).toEqual([]);
      });
    }
  }

  it('keeps any custom accent readable, even very light or very dark ones', () => {
    for (const accent of ['#ffff00', '#000000', '#ffffff', '#7f7f7f', '#00ff88', '#ff0066']) {
      for (const mode of ['dark', 'light'] as const) {
        const a = { ...DEFAULT_APPEARANCE, preset: 'adaptive-dynamic' as const, accent, mode, gradient: 100 };
        const failing = contrastReport(resolveTheme(a, env)).filter((c) => !c.passes);
        expect(failing, `${accent} ${mode}`).toEqual([]);
      }
    }
  });
});

describe('theme engine', () => {
  it('follows the system scheme only in system mode', () => {
    const a = { ...DEFAULT_APPEARANCE, mode: 'system' as const };
    expect(resolveTheme(a, { prefersDark: true, prefersReducedMotion: false }).scheme).toBe('dark');
    expect(resolveTheme(a, { prefersDark: false, prefersReducedMotion: false }).scheme).toBe('light');
    expect(resolveTheme({ ...a, mode: 'light' }, env).scheme).toBe('light');
  });

  it('honours reduced motion and the motion setting', () => {
    const sys = resolveTheme(DEFAULT_APPEARANCE, { prefersDark: true, prefersReducedMotion: true });
    expect(sys.attrs['data-q-motion']).toBe('subtle');
    expect(sys.vars['--q-move']).toBe('0');
    const off = resolveTheme({ ...DEFAULT_APPEARANCE, motion: 'off' }, env);
    expect(off.vars['--q-dur-base']).toBe('0ms');
    const full = resolveTheme({ ...DEFAULT_APPEARANCE, motion: 'full' }, { prefersDark: true, prefersReducedMotion: true });
    expect(full.vars['--q-dur-base']).toBe('200ms');
  });

  it('turns glass and background light off in high contrast', () => {
    const t = resolveTheme({ ...DEFAULT_APPEARANCE, glass: 100, background: 100, highContrast: true }, env);
    expect(t.vars['--q-glass-blur']).toBe('0px');
    expect(t.vars['--q-mesh-1']).toMatch(/\/ 0\)$/);
  });

  it('maps density to control sizes', () => {
    expect(resolveTheme({ ...DEFAULT_APPEARANCE, density: 'compact' }, env).vars['--q-control-h']).toBe('30px');
    expect(resolveTheme({ ...DEFAULT_APPEARANCE, density: 'spacious' }, env).vars['--q-control-h']).toBe('42px');
  });

  it('caches both schemes for the boot script', () => {
    const cache = buildThemeCache({ ...DEFAULT_APPEARANCE, mode: 'system' }, false);
    expect(cache.light.attrs['data-q-scheme']).toBe('light');
    expect(cache.dark.attrs['data-q-scheme']).toBe('dark');
    expect(THEME_BOOT_SCRIPT).toContain('zapx.quantum.theme.v1');
    // Only parses the constant boot script to prove it is valid JavaScript; it is never run.
    // eslint-disable-next-line no-new-func
    expect(() => new Function(THEME_BOOT_SCRIPT)).not.toThrow();
  });
});

describe('appearance settings', () => {
  it('defaults to the SampCode Professional theme in light mode (2027-01-01, one look)', () => {
    expect(DEFAULT_APPEARANCE).toMatchObject({ preset: 'sampcode-pro', mode: 'light' });
    expect(buildThemeCache(DEFAULT_APPEARANCE, false).light.attrs['data-q-scheme']).toBe('light');
  });

  it('moves settings saved before the professional look onto it once, keeping the rest', () => {
    const old = sanitizeAppearance({ version: 1, preset: 'midnight-aurora', mode: 'dark', glass: 45, density: 'compact', motion: 'off' });
    expect(old).toMatchObject({ preset: 'sampcode-pro', mode: 'light', glass: 0, density: 'compact', motion: 'off', look: 2 });
    const picked = sanitizeAppearance({ ...old, preset: 'cosmic-dark', mode: 'dark' });
    expect(picked).toMatchObject({ preset: 'cosmic-dark', mode: 'dark', look: 2 });
  });

  it('sanitizes stored settings', () => {
    const a = sanitizeAppearance({ look: 2, preset: 'cyber-pulse', glass: 250, accent: '#ABC', density: 'huge', extra: 1 });
    expect(a.preset).toBe('cyber-pulse');
    expect(a.glass).toBe(100);
    expect(a.accent).toBe('#aabbcc');
    expect(a.density).toBe('comfortable');
    expect(a).not.toHaveProperty('extra');
    expect(sanitizeAppearance('nonsense')).toEqual(DEFAULT_APPEARANCE);
  });

  it('validates input strictly', () => {
    expect(validateAppearance({ ...DEFAULT_APPEARANCE })).toEqual([]);
    expect(validateAppearance({ preset: 'neon' })).toEqual(['preset is not a known theme']);
    expect(validateAppearance({ glass: -1, accent: 'blue', hack: true })).toHaveLength(3);
    expect(validateAppearance([])).toHaveLength(1);
  });

  it('keeps per-area theme families (blueprint phase 5)', () => {
    const a = sanitizeAppearance({
      look: 2,
      preset: 'neon-ai',
      modules: { analysis: 'arctic-glass', settings: 'nope', bogus: 'cyber-pulse' },
    });
    expect(a.modules).toEqual({ analysis: 'arctic-glass' });
    expect(appearanceFor(a, 'analysis').preset).toBe('arctic-glass');
    expect(appearanceFor(a, 'analysis').mode).toBe(a.mode);
    expect(appearanceFor(a, 'build')).toBe(a);
    expect(appearanceFor(a, null)).toBe(a);
    expect(sanitizeAppearance({ look: 2, preset: 'neon-ai' })).not.toHaveProperty('modules');
    expect(validateAppearance({ modules: { analysis: 'arctic-glass' } })).toEqual([]);
    expect(validateAppearance({ modules: { analysis: 'x', y: 'neon-ai' } })).toHaveLength(2);
  });

  it('stores the welcome intro switch only when it is off', () => {
    expect(sanitizeAppearance({ preset: 'cosmic-dark' })).not.toHaveProperty('intro');
    expect(sanitizeAppearance({ intro: true })).not.toHaveProperty('intro');
    expect(sanitizeAppearance({ intro: false }).intro).toBe(false);
    expect(sanitizeAppearance({ glass: 10 }, { ...DEFAULT_APPEARANCE, intro: false }).intro).toBe(false);
    expect(validateAppearance({ intro: false })).toEqual([]);
    expect(validateAppearance({ intro: 'no' })).toEqual(['intro must be true or false']);
  });
});

describe('signature themes (2026-12-31 redesign)', () => {
  it('lists nine known presets (SampCode Professional first), each with a multicolour aurora', () => {
    expect(SIGNATURE_PRESET_IDS).toHaveLength(9);
    expect(SIGNATURE_PRESET_IDS[0]).toBe('sampcode-pro');
    for (const id of SIGNATURE_PRESET_IDS) {
      expect(PRESETS[id]).toBeDefined();
      for (const mode of ['light', 'dark'] as const) {
        const t = resolveTheme({ ...DEFAULT_APPEARANCE, preset: id, mode }, { prefersDark: false, prefersReducedMotion: false });
        expect(t.vars['--q-aurora']).toMatch(/^linear-gradient/);
        expect(t.vars['--q-accent-4']).toMatch(/^#/);
      }
    }
  });

  it('drops the aurora to a solid accent in high contrast', () => {
    const t = resolveTheme({ ...DEFAULT_APPEARANCE, highContrast: true }, { prefersDark: true, prefersReducedMotion: false });
    expect(t.vars['--q-aurora']).toBe(t.palette.accent);
  });
});
