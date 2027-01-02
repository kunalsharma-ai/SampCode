import { describe, expect, it } from 'vitest';
import {
  PANEL_BRANDS,
  answerIcons,
  experienceActive,
  experienceTheme,
  iconForAnswer,
  panelAudience,
  parsePresentation,
  surveyIconIds,
  themeSchema,
  welcomeLayoutOf,
} from './index';

describe('experience (ADR 0102)', () => {
  it('older presentations parse with no panel and the general topic, and change nothing', () => {
    const p = parsePresentation({});
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.presentation.experience.panel).toBe('none');
    expect(p.presentation.experience.topic).toBe('general');
    expect(p.presentation.experience.autoAdvance).toEqual({ enabled: false, delayMs: 700 });
    expect(experienceActive(p.presentation.experience)).toBe(false);
  });

  it('keeps the three panel brands apart', () => {
    expect(PANEL_BRANDS.t2o.audiences.map((a) => a.id)).toEqual(['consumer', 'business']);
    expect(PANEL_BRANDS.mfr.audiences.map((a) => a.id)).toEqual(['rewards']);
    expect(PANEL_BRANDS.mho.audiences.map((a) => a.id)).toEqual(['hcp', 'healthcare', 'patient', 'caregiver', 'team']);
    expect(new Set(Object.values(PANEL_BRANDS).map((b) => b.supportEmail)).size).toBe(3);
    // An audience of another panel is never used.
    expect(panelAudience('mfr', 'hcp')?.id).toBe('rewards');
  });

  it('matches meaningful icons, topic first', () => {
    expect(iconForAnswer('Battery electric vehicle (BEV)', 'automotive')).toBe('battery-charging');
    expect(iconForAnswer('Tablet', 'pharma')).toBe('pill');
    expect(iconForAnswer('Tablet', 'technology')).toBe('tablet');
    expect(iconForAnswer("Don't know", 'automotive')).toBe('circle-help');
    expect(iconForAnswer('Neither agree nor disagree')).toBe('meh');
    expect(iconForAnswer('Strongly disagree')).toBe('thumbs-down');
    expect(iconForAnswer('Beach holiday', 'travel')).toBe('tree-palm');
    expect(iconForAnswer('No, never')).toBe('x');
    expect(iconForAnswer('18-24')).toBeNull();
    expect(iconForAnswer('Apple')).toBeNull();
  });

  it('shows automatic icons only when most answers have one, and honours the author', () => {
    const ages = ['18-24', '25-34', '35-44'].map((label) => ({ label }));
    expect(answerIcons(ages, 'general')).toBeNull();
    const fuels = ['Petrol', 'Diesel', 'Electric', 'Hybrid', 'Other'].map((label) => ({ label }));
    expect(answerIcons(fuels, 'automotive')).toEqual(['fuel', 'fuel', 'battery-charging', 'leaf', 'ellipsis']);
    expect(answerIcons([{ label: '18-24', icon: 'star' }, { label: '25-34' }], 'general')).toEqual(['star', null]);
    expect(answerIcons([{ label: 'Petrol', icon: 'none' }, { label: 'Diesel' }], 'automotive')).toEqual([null, 'fuel']);
    expect(answerIcons(fuels, 'automotive', false)).toBeNull();
  });

  it('builds a valid light theme from the panel and audience', () => {
    const base = themeSchema.parse({});
    const t = experienceTheme(base, { panel: 'mho', audience: 'caregiver', topic: 'healthcare' });
    expect(themeSchema.safeParse(t).success).toBe(true);
    expect(t.accent).toBe(PANEL_BRANDS.mho.audiences[3]!.accent);
    expect(t.colorScheme).toBe('light');
    expect(welcomeLayoutOf({ panel: 't2o', audience: 'business', topic: 'finance', welcomeLayout: 'auto' })).toBe('corporate');
    expect(welcomeLayoutOf({ panel: 'mho', audience: 'hcp', topic: 'healthcare', welcomeLayout: 'auto' })).toBe('editorial');
  });

  it('lists every icon the rules and topics use', () => {
    const ids = surveyIconIds();
    expect(ids).toContain('battery-charging');
    expect(ids).toContain('heart-pulse');
    expect(ids.length).toBeGreaterThan(100);
  });
});
