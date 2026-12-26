import { describe, expect, it } from 'vitest';
import { parseSurveyDefinition, type SurveyDefinition } from '@zapx/survey-schema';
import { analyzeSurvey, conditionHolds, fromDecipherStyleXml, fromZapxXml, toZapxXml, validatePage } from './index.js';

function make(def: unknown): SurveyDefinition {
  const r = parseSurveyDefinition(def);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.definition;
}

// Kunal, 2026-12-26: a multiple answer matrix is one grid with several answers per row (checkboxes).
const def = make({
  schemaVersion: 1,
  title: 'Multi grid',
  pages: [
    {
      id: 'P1',
      questions: [
        {
          id: 'G',
          type: 'grid',
          multiple: true,
          text: 'Which words describe each brand?',
          rows: [
            { id: 'a', label: 'Brand A' },
            { id: 'b', label: 'Brand B' },
          ],
          columns: [
            { code: 1, label: 'Modern' },
            { code: 2, label: 'Trustworthy' },
            { code: 3, label: 'Value' },
            { code: 99, label: 'None of these', exclusive: true },
          ],
        },
      ],
    },
    { id: 'P2', condition: 'selected(G.a, 2)', questions: [{ id: 'WHY', type: 'open', text: 'Why trustworthy?' }] },
  ],
});
const p1 = def.pages[0]!;

describe('multiple answer grid', () => {
  it('accepts several columns per row, sorted and de-duplicated', () => {
    const r = validatePage(def, p1, {}, { G: { a: [3, 1, 1], b: ['2'] } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.answers.G).toEqual({ a: [1, 3], b: [2] });
  });

  it('requires an answer in every row and only listed columns', () => {
    expect(validatePage(def, p1, {}, { G: { a: [1] } }).ok).toBe(false);
    expect(validatePage(def, p1, {}, { G: { a: [1], b: [7] } }).ok).toBe(false);
    expect(validatePage(def, p1, {}, { G: { a: [], b: [1] } }).ok).toBe(false);
  });

  it('refuses an exclusive column together with others in the same row', () => {
    const r = validatePage(def, p1, {}, { G: { a: [1, 99], b: [99] } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]!.message).toContain('None of these');
    expect(validatePage(def, p1, {}, { G: { a: [99], b: [99] } }).ok).toBe(true);
  });

  it('works in logic: selected(G.row, code)', () => {
    expect(conditionHolds('selected(G.a, 2)', def, { G: { a: [1, 2], b: [3] } })).toBe(true);
    expect(conditionHolds('selected(G.a, 2)', def, { G: { a: [1], b: [2] } })).toBe(false);
    expect(analyzeSurvey(def).issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('round-trips through SampCode XML', () => {
    const back = fromZapxXml(toZapxXml(def));
    const parsed = parseSurveyDefinition(back.definition);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.definition.pages[0]!.questions[0]).toMatchObject({ type: 'grid', multiple: true });
  });

  it('imports a checkbox grid as a multiple answer grid', () => {
    const r = fromDecipherStyleXml(`<survey>
  <checkbox label="Q1">
    <title>Which apply?</title>
    <row label="r1">Brand A</row>
    <row label="r2">Brand B</row>
    <col label="c1">Modern</col>
    <col label="c2">Trustworthy</col>
  </checkbox>
</survey>`);
    const q = (r.definition as SurveyDefinition | null)?.pages[0]?.questions[0];
    expect(q).toMatchObject({ type: 'grid', multiple: true });
  });
});
