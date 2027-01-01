/**
 * Survey JSON written by other tools (Kunal 2027-01-01: five AI-generated industry surveys were refused with
 * "invalid discriminator value" on `type: "text"` and "expected string, received undefined" on
 * terminations[].condition / skipLogic[].condition). The files must import with screening, termination messages
 * and branching working, through the same parseSurveyDefinition every import path uses.
 */
import { describe, expect, it } from 'vitest';
import { parseSurveyDefinition, type SurveyDefinition } from '@zapx/survey-schema';
import { analyzeSurvey, firstMatchingTermination, nextPageIndex, visibleQuestions } from './index.js';

const roles = [
  { code: 1, label: 'Engineering / R&D' },
  { code: 2, label: 'Procurement / supply chain' },
  { code: 3, label: 'Operations / manufacturing' },
  { code: 4, label: 'Student' },
  { code: 5, label: 'Not employed in aerospace' },
];

/** Shaped like the Aerospace file in Kunal's screenshot. */
const aerospace = {
  schemaVersion: 1,
  title: 'Aerospace Industry Capability, Supply Chain & Innovation Survey',
  pages: [
    {
      id: 'P1',
      title: 'Screening',
      questions: [
        { id: 'S1', type: 'single', text: 'Which best describes your role?', validations: [], options: roles, randomize: false },
        {
          id: 'S2',
          type: 'single',
          text: 'Does your company work in aerospace?',
          options: [
            { code: 1, label: 'Yes' },
            { code: 2, label: 'No' },
          ],
        },
        { id: 'S3', type: 'numeric', text: 'Years of experience?', min: 0, max: 60 },
      ],
    },
    {
      id: 'P2',
      title: 'Supply chain',
      questions: [
        {
          id: 'Q1',
          type: 'multi',
          text: 'Which challenges do you face?',
          options: [
            { code: 1, label: 'Lead times' },
            { code: 2, label: 'Certification' },
            { code: 3, label: 'Other' },
          ],
        },
        { id: 'Q1_OTHER', type: 'text', text: 'Which other challenge?', validations: [], options: [], randomize: false },
        { id: 'Q2', type: 'textarea', text: 'Describe your biggest supply risk.' },
        { id: 'Q3', type: 'scale', text: 'How resilient is your supply chain?', min: 1, max: 5 },
      ],
    },
    {
      id: 'P3',
      questions: [{ id: 'Q4', type: 'text', text: 'Anything else?', required: false }],
    },
  ],
  terminations: [
    {
      id: 'T1',
      conditions: [{ questionId: 'S1', operator: 'equals', value: 4 }],
      message: 'Thank you for your interest. This study is for professionals currently working with an aerospace company.',
    },
    {
      id: 'T2',
      conditions: [
        { questionId: 'S1', operator: 'equals', value: 5 },
        { questionId: 'S1', operator: 'equals', value: 4 },
      ],
      message: 'Not in the target group.',
    },
    { id: 'T3', conditions: [{ questionId: 'S2', operator: 'equals', value: 'No' }], message: 'Your company is not in aerospace.' },
    { id: 'T4', conditions: [{ questionId: 'S3', operator: 'less_than', value: 2 }], message: 'At least 2 years needed.' },
  ],
  skipLogic: [
    { id: 'SL1', conditions: [{ questionId: 'Q1', operator: 'contains', value: 3 }], action: 'show', targetQuestionId: 'Q1_OTHER' },
    { id: 'SL2', conditions: [{ questionId: 'Q3', operator: 'greater_than', value: 3 }], action: 'skip_to', targetQuestionId: 'Q4' },
  ],
};

const parse = (raw: unknown): { def: SurveyDefinition; notes: string[] } => {
  const p = parseSurveyDefinition(raw);
  if (!p.ok) throw new Error(JSON.stringify(p.issues));
  return { def: p.definition, notes: p.notes };
};
const q = (def: SurveyDefinition, id: string) => def.pages.flatMap((p) => p.questions).find((x) => x.id === id)!;
const shown = (def: SurveyDefinition, page: number, answers: Record<string, unknown>) =>
  visibleQuestions(def.pages[page]!, def, answers as never).map((x) => x.id);

describe('survey JSON from other tools', () => {
  it('imports the generated file with text questions as open ends', () => {
    const { def, notes } = parse(aerospace);
    expect(q(def, 'Q1_OTHER').type).toBe('open');
    expect(q(def, 'Q2')).toMatchObject({ type: 'open', multiline: true });
    expect(q(def, 'Q4').type).toBe('open');
    expect(notes.join(' ')).toContain('"text" was read as "open"');
    expect(analyzeSurvey(def).issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('turns termination condition lists into conditions and keeps their messages', () => {
    const { def } = parse(aerospace);
    expect(def.terminations.map((t) => t.condition)).toEqual(['selected(S1, 4)', 'selected(S1, 4, 5)', 'selected(S2, 2)', 'S3 < 2']);
    expect(def.terminations[0]!.message).toMatch(/aerospace company/);
    expect(firstMatchingTermination(def, { S1: 4 })?.id).toBe('T1');
    expect(firstMatchingTermination(def, { S1: 5 })?.id).toBe('T2');
    expect(firstMatchingTermination(def, { S1: 1, S2: 2 })?.message).toBe('Your company is not in aerospace.');
    expect(firstMatchingTermination(def, { S1: 1, S2: 1, S3: 1 })?.id).toBe('T4');
    expect(firstMatchingTermination(def, { S1: 1, S2: 1, S3: 10 })).toBeUndefined();
  });

  it('writes skip logic onto the questions it shows or skips', () => {
    const { def } = parse(aerospace);
    expect(q(def, 'Q1_OTHER').condition).toBe('selected(Q1, 3)');
    expect(shown(def, 1, { Q1: [1] })).not.toContain('Q1_OTHER');
    expect(shown(def, 1, { Q1: [1, 3] })).toContain('Q1_OTHER');
    // Skip to Q4 when Q3 > 3: nothing sits between Q3 and Q4, so nothing changes; a rule from S3 skips page 2.
    const jump = parse({
      ...aerospace,
      skipLogic: [{ conditions: [{ questionId: 'S3', operator: 'gte', value: 30 }], action: 'skip_to', target: 'P3' }],
    }).def;
    expect(q(jump, 'Q1').condition).toBe('not (S3 >= 30)');
    expect(nextPageIndex(jump, { S1: 1, S2: 1, S3: 40 }, 0)).toBe(2);
    expect(nextPageIndex(jump, { S1: 1, S2: 1, S3: 5 }, 0)).toBe(1);
  });

  it('reports logic it cannot read instead of dropping it', () => {
    const bad = parseSurveyDefinition({
      ...aerospace,
      terminations: [
        { id: 'T1', message: 'No condition at all' },
        { id: 'T2', conditions: [{ questionId: 'S2', operator: 'equals', value: 'Maybe' }] },
      ],
      skipLogic: [{ conditions: [{ questionId: 'Q1', operator: 'equals', value: 1 }], action: 'show', targetQuestionId: 'NOPE' }],
    });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.issues).toHaveLength(3);
    expect(bad.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'terminations.1.conditions.0.value',
          message: expect.stringContaining('"Maybe" is not an answer of S2'),
        }),
        expect.objectContaining({ path: 'skipLogic.0', message: expect.stringContaining('"NOPE" is not a question') }),
        expect.objectContaining({ path: 'terminations.0.condition', message: expect.stringContaining('has no condition') }),
      ]),
    );
  });

  it('leaves SampCode survey JSON exactly as it was', () => {
    const own = parse({
      schemaVersion: 1,
      title: 'Own',
      pages: [{ id: 'P1', questions: [{ id: 'A', type: 'single', text: 'A?', options: roles }] }],
      terminations: [{ id: 'T_A', condition: 'selected(A, 5)', label: 'Out' }],
    });
    expect(own.notes).toEqual([]);
    expect(own.def.terminations).toEqual([{ id: 'T_A', condition: 'selected(A, 5)', status: 'terminate', label: 'Out' }]);
  });

  it('makes termination rules from answers marked to disqualify', () => {
    const { def } = parse({
      schemaVersion: 1,
      title: 'Flags',
      pages: [
        {
          id: 'P1',
          questions: [
            {
              id: 'S1',
              type: 'radio',
              text: 'Role?',
              options: [
                { value: 1, text: 'Engineer' },
                { value: 2, text: 'Student', disqualify: true },
              ],
              terminationMessage: 'Sorry, students do not qualify.',
            },
          ],
        },
      ],
    });
    expect(q(def, 'S1')).toMatchObject({
      type: 'single',
      options: [
        { code: 1, label: 'Engineer' },
        { code: 2, label: 'Student' },
      ],
    });
    expect(def.terminations).toEqual([
      expect.objectContaining({ condition: 'selected(S1, 2)', status: 'terminate', message: 'Sorry, students do not qualify.' }),
    ]);
  });
});
