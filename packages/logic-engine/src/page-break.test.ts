import { describe, expect, it } from 'vitest';
import { parseSurveyDefinition, type SurveyDefinition } from '@zapx/survey-schema';
import { analyzeSurvey, insertPageBreak, removePageBreak, fromZapxXml, toZapxXml } from './index.js';

const parse = (raw: unknown) => {
  const p = parseSurveyDefinition(raw);
  if (!p.ok) throw new Error(JSON.stringify(p.issues));
  return p.definition as SurveyDefinition;
};
const yesNo = [
  { code: 1, label: 'Yes' },
  { code: 2, label: 'No' },
];

const survey = parse({
  schemaVersion: 1,
  title: 'Breaks',
  pages: [
    {
      id: 'P1',
      title: 'About you',
      description: 'A few questions about you.',
      image: { kind: 'image', id: 'logo_abcdefghij', alt: 'Logo' },
      questions: [
        { id: 'AGE', type: 'numeric', text: 'Age?' },
        { id: 'KIDS', type: 'single', text: 'Kids?', options: yesNo },
        { id: 'PETS', type: 'single', text: 'Pets?', options: yesNo },
      ],
    },
    { id: 'P2', condition: 'KIDS == 1', questions: [{ id: 'NKIDS', type: 'numeric', text: 'How many?', condition: 'AGE > 20' }] },
    { id: 'P3', questions: [{ id: 'END', type: 'info', text: 'Thanks' }] },
  ],
});

describe('page breaks', () => {
  it('moves the questions after a page break to a new page right after it', () => {
    const d = insertPageBreak(survey, 0, 0);
    expect(d.pages.map((p) => p.id)).toEqual(['P1', 'P4', 'P2', 'P3']);
    expect(d.pages[0]!.questions.map((q) => q.id)).toEqual(['AGE']);
    expect(d.pages[1]!.questions.map((q) => q.id)).toEqual(['KIDS', 'PETS']);
    // The title section stays on the first part.
    expect(d.pages[0]!.title).toBe('About you');
    expect(d.pages[1]!.title).toBeUndefined();
    expect(analyzeSurvey(d).issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('does nothing after the last question of a page', () => {
    expect(insertPageBreak(survey, 0, 2)).toBe(survey);
  });

  it('removing a page break joins the page to the one before, keeping its condition on the questions', () => {
    const r = removePageBreak(survey, 1);
    expect(r.blocked).toBeUndefined();
    expect(r.def.pages.map((p) => p.id)).toEqual(['P1', 'P3']);
    const nkids = r.def.pages[0]!.questions.find((q) => q.id === 'NKIDS')!;
    expect(nkids.condition).toBe('(KIDS == 1) and (AGE > 20)');
  });

  it('break then merge gives back the same page', () => {
    const d = removePageBreak(insertPageBreak(survey, 0, 1), 1).def;
    expect(d.pages[0]).toEqual(survey.pages[0]);
  });

  it('keeps loops and blocks in step and refuses to mix pages across them', () => {
    const withBlock = parse({
      ...survey,
      pages: [...survey.pages, { id: 'P5', questions: [{ id: 'X', type: 'info', text: 'x' }] }],
      blocks: [{ id: 'B1', pages: ['P3', 'P5'] }],
    });
    const split = insertPageBreak(withBlock, 0, 0);
    expect(split.blocks![0]!.pages).toEqual(['P3', 'P5']);
    expect(removePageBreak(withBlock, 2).blocked).toMatch(/randomized block \(B1\)/);
    const r = removePageBreak(withBlock, 3);
    expect(r.removedBlocks).toEqual(['B1']);
    expect(r.def.blocks).toEqual([]);
  });

  it('page title, description and picture survive the XML round trip', () => {
    const back = fromZapxXml(toZapxXml(survey));
    expect(back.warnings).toEqual([]);
    const def = parse(back.definition);
    expect(def.pages[0]!.description).toBe('A few questions about you.');
    expect(def.pages[0]!.image).toEqual({ kind: 'image', id: 'logo_abcdefghij', alt: 'Logo' });
  });
});
