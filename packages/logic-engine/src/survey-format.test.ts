/**
 * Issue #257: generated survey JSON must pass the real import and work from screening to the end. The example
 * survey the studio hands to AI tools (and the AI Architect's format guide) is SampCode's own format, and the
 * shapes AI tools commonly write for rating, NPS and yes/no questions import too.
 */
import { describe, expect, it } from 'vitest';
import { EXAMPLE_SURVEY, SURVEY_FORMAT_GUIDE, parseSurveyDefinition, type SurveyDefinition } from '@zapx/survey-schema';
import { analyzeSurvey, firstMatchingTermination, nextPageIndex, visibleQuestions } from './index.js';

const load = (raw: unknown) => {
  const p = parseSurveyDefinition(raw);
  if (!p.ok) throw new Error(JSON.stringify(p.issues));
  return p as { definition: SurveyDefinition; notes: string[] };
};

describe('the example survey given to AI tools', () => {
  const { definition: def, notes } = load(EXAMPLE_SURVEY);

  it('imports as is: no rewrites, no logic errors', () => {
    expect(notes).toEqual([]);
    expect(analyzeSurvey(def).issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('screens out with the rule’s own message and lets eligible respondents continue', () => {
    expect(firstMatchingTermination(def, { S1: 16, S2: 1 })).toMatchObject({ id: 'T_UNDER18', message: expect.stringContaining('18') });
    expect(firstMatchingTermination(def, { S1: 30, S2: 4 })).toMatchObject({ id: 'T_NO_COFFEE', message: expect.any(String) });
    expect(firstMatchingTermination(def, { S1: 30, S2: 1 })).toBeUndefined();
    expect(nextPageIndex(def, { S1: 30, S2: 1 }, 0)).toBe(1);
  });

  it('shows or skips conditional questions and pages from earlier answers', () => {
    const p2 = (answers: Record<string, unknown>) => visibleQuestions(def.pages[1]!, def, answers as never).map((q) => q.id);
    expect(p2({ Q1: [1] })).not.toContain('Q1_OTHER');
    expect(p2({ Q1: [97] })).toContain('Q1_OTHER');
    // The coffee shop page is asked only of coffee shop buyers.
    expect(nextPageIndex(def, { S1: 30, S2: 1, Q1: [1] }, 1)).toBe(2);
    expect(nextPageIndex(def, { S1: 30, S2: 1, Q1: [2] }, 1)).toBe(3);
  });

  it('is described by the format guide, including termination messages and conditions', () => {
    expect(SURVEY_FORMAT_GUIDE).toContain('"message"?: string');
    expect(SURVEY_FORMAT_GUIDE).toContain('there is no "skipLogic" list');
  });
});

describe('question shapes AI tools write', () => {
  const survey = (questions: unknown[]) => ({ schemaVersion: 1, title: 'T', pages: [{ id: 'P1', questions }] });

  it('reads rating, Likert, NPS and yes/no questions', () => {
    const { definition, notes } = load(
      survey([
        { id: 'R1', type: 'rating', text: 'Rate us' },
        { id: 'R2', type: 'star_rating', text: 'Stars', stars: 10 },
        { id: 'L1', type: 'likert', text: 'I like it', options: ['Disagree', 'Neutral', 'Agree'] },
        { id: 'N1', type: 'nps', text: 'Recommend?' },
        { id: 'Y1', type: 'yes_no', text: 'Do you own a car?' },
        { id: 'Y2', type: 'boolean', text: 'Shown if car', display_logic: { questionId: 'Y1', operator: 'equals', value: 'Yes' } },
      ]),
    );
    const q = Object.fromEntries(definition.pages[0]!.questions.map((x) => [x.id, x as Record<string, unknown>]));
    expect(q.R1).toMatchObject({ type: 'scale', min: 1, max: 5 });
    expect(q.R2).toMatchObject({ type: 'scale', min: 1, max: 10 });
    expect(q.L1).toMatchObject({ type: 'single', options: [{ code: 1, label: 'Disagree' }, { code: 2 }, { code: 3 }] });
    expect(q.N1).toMatchObject({ type: 'scale', min: 0, max: 10, nps: true });
    expect(q.Y1).toMatchObject({
      type: 'single',
      options: [
        { code: 1, label: 'Yes' },
        { code: 2, label: 'No' },
      ],
    });
    expect(q.Y2!.condition).toBeTruthy();
    expect(visibleQuestions(definition.pages[0]!, definition, { Y1: 1 } as never).map((x) => x.id)).toContain('Y2');
    expect(visibleQuestions(definition.pages[0]!, definition, { Y1: 2 } as never).map((x) => x.id)).not.toContain('Y2');
    expect(notes.length).toBeGreaterThan(0);
  });

  it('keeps a rating range the file gives', () => {
    const { definition } = load(survey([{ id: 'R1', type: 'rating', text: 'Rate', min: 0, max: 7 }]));
    expect(definition.pages[0]!.questions[0]).toMatchObject({ type: 'scale', min: 0, max: 7 });
  });
});
