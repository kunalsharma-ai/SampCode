import { describe, expect, it } from 'vitest';
import { parseSurveyDefinition, type SurveyDefinition } from '@zapx/survey-schema';
import {
  analyzeSurvey,
  insertPageBreak,
  pageBreakAfterEveryQuestion,
  removeAllPageBreaks,
  removePageBreak,
  fromZapxXml,
  toZapxXml,
} from './index.js';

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

describe('page break after every question (issue #262)', () => {
  it('gives every question its own page, keeping order, IDs, conditions and page details', () => {
    const { def: d, added } = pageBreakAfterEveryQuestion(survey);
    expect(added).toBe(2);
    expect(d.pages.map((p) => p.questions.map((q) => q.id))).toEqual([['AGE'], ['KIDS'], ['PETS'], ['NKIDS'], ['END']]);
    expect(d.pages.map((p) => p.id)).toEqual(['P1', 'P4', 'P5', 'P2', 'P3']);
    expect(d.pages[0]).toMatchObject({ title: 'About you', description: 'A few questions about you.' });
    expect(d.pages[1]!.title).toBeUndefined();
    expect(d.pages[3]!.condition).toBe('KIDS == 1');
    expect(d.pages[3]!.questions[0]!.condition).toBe('AGE > 20');
    expect(analyzeSurvey(d).issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('adds nothing twice and no empty page at the end', () => {
    const once = pageBreakAfterEveryQuestion(survey).def;
    const twice = pageBreakAfterEveryQuestion(once);
    expect(twice.added).toBe(0);
    expect(twice.def).toEqual(once);
    expect(once.pages.every((p) => p.questions.length === 1)).toBe(true);
  });

  it('copies a page condition to its new pages and keeps loops and blocks in step', () => {
    const looped = parse({
      ...survey,
      pages: [
        { id: 'P1', questions: [{ id: 'A', type: 'info', text: 'a' }] },
        {
          id: 'P2',
          condition: 'true',
          questions: [
            { id: 'B', type: 'info', text: 'b' },
            { id: 'C', type: 'info', text: 'c' },
          ],
        },
      ],
      blocks: [{ id: 'BL', pages: ['P1', 'P2'] }],
    });
    const d = pageBreakAfterEveryQuestion(looped).def;
    expect(d.pages.map((p) => p.id)).toEqual(['P1', 'P2', 'P3']);
    expect(d.pages[2]!.condition).toBe('true');
    expect(d.blocks![0]!.pages).toEqual(['P1', 'P2', 'P3']);
  });

  it('removes all page breaks again, back to the same questions on one page', () => {
    const split = pageBreakAfterEveryQuestion(survey).def;
    const r = removeAllPageBreaks(split);
    expect(r.removed).toBe(4);
    expect(r.kept).toEqual([]);
    expect(r.def.pages).toHaveLength(1);
    expect(r.def.pages[0]!.questions.map((q) => q.id)).toEqual(['AGE', 'KIDS', 'PETS', 'NKIDS', 'END']);
    // The page condition of the old P2 now sits on its question, combined with the question's own.
    expect(r.def.pages[0]!.questions[3]!.condition).toBe('(KIDS == 1) and (AGE > 20)');
  });
});
