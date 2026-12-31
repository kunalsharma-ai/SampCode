import { describe, expect, it } from 'vitest';
import { parseSurveyDefinition, type Question, type SurveyDefinition } from '@zapx/survey-schema';
import { planTypeChange, typeChangeTargets } from './index.js';

const parse = (raw: unknown) => {
  const p = parseSurveyDefinition(raw);
  if (!p.ok) throw new Error(JSON.stringify(p.issues));
  return p.definition as SurveyDefinition;
};
const brands = [
  { code: 1, label: 'Alpha' },
  { code: 2, label: 'Beta' },
  { code: 3, label: 'None of these', exclusive: true, anchor: true },
];
const survey = parse({
  schemaVersion: 1,
  title: 'Types',
  pages: [
    {
      id: 'P1',
      questions: [
        {
          id: 'Q1',
          type: 'single',
          text: 'Which brand?',
          help: 'Pick one',
          required: false,
          catalogType: 'single',
          media: { kind: 'image', id: 'img_1234567890', alt: 'Logo' },
          options: brands.slice(0, 2),
          display: 'search',
          optionsFrom: undefined,
        },
        {
          id: 'Q2',
          type: 'multi',
          text: 'Which brands?',
          options: brands,
          maxSelected: 2,
          catalogType: 'multi-dropdown',
          display: 'dropdown',
        },
        {
          id: 'Q3',
          type: 'single',
          text: 'Favourite?',
          options: brands.slice(0, 2),
          optionsFrom: { question: 'Q2' },
          condition: 'Q2 == 1',
        },
        { id: 'AGE', type: 'numeric', text: 'Age?', min: 18, max: 99, unit: 'years' },
        { id: 'WHY', type: 'open', text: 'Why?', multiline: true },
        { id: 'EMAIL', type: 'open', text: 'Email?', format: 'email' },
        { id: 'NPS', type: 'scale', text: 'Recommend?', nps: true, min: 0, max: 10 },
        { id: 'ONE', type: 'single', text: 'Only one option', options: [{ code: 1, label: 'Yes' }] },
      ],
    },
  ],
  terminations: [{ id: 'T1', condition: 'selected(Q2, 2)', label: 'No' }],
});
const qOf = (def: SurveyDefinition, id: string) =>
  def.pages.flatMap((p) => p.questions).find((q) => q.id === id) as Question & Record<string, unknown>;

describe('typeChangeTargets', () => {
  it('offers only safe conversions', () => {
    expect(typeChangeTargets(qOf(survey, 'Q1'))).toEqual(['multi', 'ranking', 'sum']);
    expect(typeChangeTargets(qOf(survey, 'AGE'))).toEqual(['open']); // 18-99 is too wide for a rating scale
    expect(typeChangeTargets(qOf(survey, 'WHY'))).toEqual(['numeric']);
    expect(typeChangeTargets(qOf(survey, 'EMAIL'))).toEqual([]);
    expect(typeChangeTargets(qOf(survey, 'NPS'))).toEqual(['numeric']);
    expect(typeChangeTargets(qOf(survey, 'ONE'))).toEqual(['multi']); // ranking and sum need 2 options
  });
});

describe('planTypeChange', () => {
  it('Single choice to Multiple choice keeps text, options, codes, media, help and required', () => {
    const plan = planTypeChange(survey, 'Q1', 'multi');
    const q = plan.question as Question & Record<string, unknown>;
    expect(q).toMatchObject({
      id: 'Q1',
      type: 'multi',
      text: 'Which brand?',
      help: 'Pick one',
      required: false,
      media: { kind: 'image', id: 'img_1234567890' },
      options: brands.slice(0, 2),
      display: 'dropdown',
      catalogType: 'multi-dropdown',
    });
    expect(plan.changes.join(' ')).toMatch(/Searchable dropdown/);
    expect(plan.review).toEqual([]);
    expect(parseSurveyDefinition(plan.def).ok).toBe(true);
    expect(qOf(plan.def, 'Q1').type).toBe('multi');
  });

  it('Multiple choice to Single choice lists the removed exclusive flag and answer limits', () => {
    const plan = planTypeChange(survey, 'Q2', 'single');
    const q = plan.question as Question & Record<string, unknown>;
    expect(q.type).toBe('single');
    expect((q.options as Array<{ exclusive?: boolean }>).some((o) => o.exclusive)).toBe(false);
    expect(q.maxSelected).toBeUndefined();
    expect(q.catalogType).toBe('dropdown');
    expect(plan.changes.join(' ')).toMatch(/"None of these" no longer clears/);
    expect(plan.changes.join(' ')).toMatch(/Maximum answers \(2\)/);
    // selected() and == work the same on single and multiple choice: nothing to review.
    expect(plan.review).toEqual([]);
    expect(parseSurveyDefinition(plan.def).ok).toBe(true);
  });

  it('Constant sum drops carry forward links to the question and lists logic to check', () => {
    const plan = planTypeChange(survey, 'Q2', 'sum');
    expect(plan.question).toMatchObject({ type: 'sum', total: 100, integer: true, catalogType: 'constant-sum' });
    expect(qOf(plan.def, 'Q3').optionsFrom).toBeUndefined();
    expect(plan.changes.join(' ')).toMatch(/Q3 no longer carries forward/);
    expect(plan.review.join(' ')).toMatch(/Q3 display condition uses Q2/);
    expect(plan.review.join(' ')).toMatch(/Termination T1 uses Q2/);
    expect(parseSurveyDefinition(plan.def).ok).toBe(true);
  });

  it('Open text and Numeric convert both ways', () => {
    const toNum = planTypeChange(survey, 'WHY', 'numeric');
    expect(toNum.question).toMatchObject({ type: 'numeric', integer: true, text: 'Why?' });
    expect(toNum.changes.join(' ')).toMatch(/several lines/);
    const toOpen = planTypeChange(survey, 'AGE', 'open');
    expect(toOpen.question).toMatchObject({ type: 'open', maxLength: 2000 });
    expect(toOpen.changes.join(' ')).toMatch(/minimum 18, maximum 99, unit "years"/);
    expect(parseSurveyDefinition(toOpen.def).ok).toBe(true);
  });

  it('Rating scale to Numeric keeps the range and says NPS reporting goes', () => {
    const plan = planTypeChange(survey, 'NPS', 'numeric');
    expect(plan.question).toMatchObject({ type: 'numeric', min: 0, max: 10 });
    expect(plan.changes.join(' ')).toMatch(/NPS reporting/);
    const back = planTypeChange(plan.def, 'NPS', 'scale');
    expect(back.question).toMatchObject({ type: 'scale', min: 0, max: 10, nps: false });
  });

  it('refuses unsafe conversions', () => {
    expect(() => planTypeChange(survey, 'EMAIL', 'numeric')).toThrow(/email/);
    expect(() => planTypeChange(survey, 'Q1', 'open')).toThrow(/not a compatible type/);
  });
});
