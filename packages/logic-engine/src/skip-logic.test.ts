import { describe, expect, it } from 'vitest';
import { parseSurveyDefinition, type SurveyDefinition } from '@zapx/survey-schema';
import { addSkipRule, analyzeSurvey, nextPageIndex, removeSkipRule, skipRulesFrom, skippedBy, visibleQuestions } from './index.js';

const parse = (raw: unknown) => {
  const p = parseSurveyDefinition(raw);
  if (!p.ok) throw new Error(JSON.stringify(p.issues));
  return p.definition as SurveyDefinition;
};
const yesNo = [
  { code: 1, label: 'Yes' },
  { code: 2, label: 'No' },
  { code: 3, label: 'Not sure' },
];
const survey = parse({
  schemaVersion: 1,
  title: 'Skips',
  pages: [
    {
      id: 'P1',
      questions: [
        { id: 'CAR', type: 'single', text: 'Own a car?', options: yesNo },
        { id: 'BRAND', type: 'open', text: 'Which brand?' },
        { id: 'AGE', type: 'numeric', text: 'Age?' },
      ],
    },
    { id: 'P2', condition: 'AGE > 20 or AGE < 5', questions: [{ id: 'KM', type: 'numeric', text: 'Km per year?' }] },
    {
      id: 'P3',
      questions: [
        { id: 'FUEL', type: 'single', text: 'Fuel?', options: yesNo, condition: 'CAR == 1' },
        { id: 'NPS', type: 'numeric', text: 'Recommend?' },
      ],
    },
    { id: 'P4', questions: [{ id: 'END', type: 'info', text: 'Thanks' }] },
  ],
});

describe('skip logic', () => {
  it('lists what a jump passes over', () => {
    expect(skippedBy(survey, 'CAR', { kind: 'question', id: 'AGE' })).toEqual({ pages: [], questions: ['BRAND'] });
    expect(skippedBy(survey, 'CAR', { kind: 'question', id: 'NPS' })).toEqual({ pages: ['P2'], questions: ['BRAND', 'AGE', 'FUEL'] });
    expect(skippedBy(survey, 'CAR', { kind: 'page', id: 'P3' })).toEqual({ pages: ['P2'], questions: ['BRAND', 'AGE'] });
    expect(skippedBy(survey, 'CAR', { kind: 'end' })).toEqual({ pages: ['P2', 'P3', 'P4'], questions: ['BRAND', 'AGE'] });
    // Backwards or onto itself: nothing.
    expect(skippedBy(survey, 'AGE', { kind: 'question', id: 'CAR' })).toEqual({ pages: [], questions: [] });
  });

  it('writes the rule as display conditions the engine already runs, and finds it again', () => {
    const d = addSkipRule(survey, 'CAR', [3, 2], { kind: 'question', id: 'NPS' });
    const p = (id: string) => d.pages.find((x) => x.id === id)!;
    const q = (id: string) => d.pages.flatMap((x) => x.questions).find((x) => x.id === id)!;
    expect(q('BRAND').condition).toBe('not selected(CAR, 2, 3)');
    expect(p('P2').condition).toBe('(AGE > 20 or AGE < 5) and not selected(CAR, 2, 3)');
    expect(q('FUEL').condition).toBe('CAR == 1 and not selected(CAR, 2, 3)');
    expect(q('NPS').condition).toBeUndefined();
    expect(analyzeSurvey(d).issues.filter((i) => i.severity === 'error')).toEqual([]);

    // "No" skips BRAND and AGE on the same page, the whole of P2 and FUEL.
    const no = { CAR: 2, AGE: 30 };
    expect(visibleQuestions(d.pages[0]!, d, no).map((x) => x.id)).toEqual(['CAR']);
    expect(nextPageIndex(d, no, 0)).toBe(2);
    const yes = { CAR: 1, AGE: 30 };
    expect(visibleQuestions(d.pages[0]!, d, yes).map((x) => x.id)).toEqual(['CAR', 'BRAND', 'AGE']);
    expect(nextPageIndex(d, yes, 0)).toBe(1);

    expect(skipRulesFrom(d, 'CAR')).toEqual([
      { clause: 'not selected(CAR, 2, 3)', source: 'CAR', codes: [2, 3], pages: ['P2'], questions: ['BRAND', 'AGE', 'FUEL'] },
    ]);
  });

  it('removes a rule and gives back the original conditions', () => {
    let d = addSkipRule(survey, 'CAR', [2], { kind: 'end' });
    d = addSkipRule(d, 'CAR', [3], { kind: 'page', id: 'P3' });
    expect(skipRulesFrom(d, 'CAR')).toHaveLength(2);
    d = removeSkipRule(d, 'not selected(CAR, 2)');
    d = removeSkipRule(d, 'not selected(CAR, 3)');
    expect(d).toEqual(survey);
  });
});
