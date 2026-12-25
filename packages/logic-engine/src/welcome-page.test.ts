/** Welcome page (Kunal, 2026-12-25, ADR 0058): instructions, translations, XML and the change list. */
import { describe, expect, it } from 'vitest';
import { instructionLines, introPageOf, surveyDefinitionSchema } from '@zapx/survey-schema';
import { diffSurveys, fromZapxXml, localizeDefinition, localizeMessages, textKeys, toZapxXml } from './index.js';

const def = surveyDefinitionSchema.parse({
  schemaVersion: 1,
  title: 'Coffee study',
  welcome: 'Thank you for taking part.',
  welcomeImage: { kind: 'image', id: 'media_logo_0001', alt: 'Logo' },
  intro: { enabled: true, title: 'Before you begin', instructions: '- About 5 minutes\n- No wrong answers', startLabel: 'Go' },
  pages: [{ id: 'P1', questions: [{ type: 'open', id: 'Q1', text: 'Why?' }] }],
});

describe('welcome page', () => {
  it('reads one instruction per line without typed bullets or numbers', () => {
    expect(instructionLines(' - One\n\n• Two\r\n3) Three\n4. Four\n* Five\n5 minutes')).toEqual([
      'One',
      'Two',
      'Three',
      'Four',
      'Five',
      '5 minutes',
    ]);
    expect(instructionLines(undefined)).toEqual([]);
  });

  it('is shown only when turned on', () => {
    expect(introPageOf(def)?.title).toBe('Before you begin');
    expect(introPageOf({ ...def, intro: { ...def.intro!, enabled: false } })).toBeNull();
    expect(introPageOf({})).toBeNull();
  });

  it('is translated with the rest of the survey, Start button included', () => {
    const keys = textKeys(def).map((k) => k.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        'survey.intro.title',
        'survey.intro.instructions',
        'survey.intro.startLabel',
        'survey.welcomeImage.alt',
        'ui.start',
      ]),
    );
    const texts: Record<string, { text: string; source: string; status: 'reviewed' }> = {};
    for (const k of textKeys(def)) texts[k.key] = { text: `FR ${k.source}`, source: k.source, status: 'reviewed' };
    const fr = { tag: 'fr', name: 'Français', enabled: true, texts };
    const loc = localizeDefinition(def, fr);
    expect(loc.intro).toEqual({
      enabled: true,
      title: 'FR Before you begin',
      instructions: 'FR - About 5 minutes\n- No wrong answers',
      startLabel: 'FR Go',
    });
    expect(loc.welcomeImage?.alt).toBe('FR Logo');
    expect(localizeMessages(undefined, fr).start).toBe('FR Start survey');
  });

  it('round-trips through SampCode XML and shows in the change list', () => {
    const xml = toZapxXml(def);
    expect(xml).toContain('<intro enabled="true" title="Before you begin" startLabel="Go">');
    const back = fromZapxXml(xml);
    expect(back.warnings).toEqual([]);
    expect((back.definition as { intro?: unknown }).intro).toEqual(def.intro);
    const changed = diffSurveys(def, { ...def, intro: { ...def.intro!, startLabel: 'Begin' } });
    expect(changed.items.find((i) => i.entity === 'survey')?.fields).toContain('welcomePage');
  });
});
