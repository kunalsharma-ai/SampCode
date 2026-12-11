import { describe, expect, it } from 'vitest';
import { parseSurveyDefinition, repairIds, toPageId } from './index.js';

const q = (id: string) => ({
  id,
  type: 'single',
  text: 'Pick one?',
  options: [
    { code: 1, label: 'Yes' },
    { code: 2, label: 'No' },
  ],
});

describe('internal IDs are made safe silently', () => {
  it('accepts a page whose ID was copied from its title, and keeps the title as written', () => {
    const title = 'Welcome to demo survey. please proceed! (£, é, ü, 日本, "quotes" & <tags>)';
    const r = parseSurveyDefinition({
      schemaVersion: 1,
      title: 'Screener Check: "100%" & more?',
      welcome: 'Welcome to text survey please proceed for the survey testing… #1 @ 50% off!',
      pages: [{ id: title, title, questions: [q('Q1')] }],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.definition.pages[0]!.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(r.definition.pages[0]!.id.startsWith('Welcome_to_demo_survey_please_proceed')).toBe(true);
    expect(r.definition.pages[0]!.title).toBe(title);
    expect(r.definition.title).toBe('Screener Check: "100%" & more?');
  });

  it('fills missing or empty page IDs, keeps them unique and keeps valid ones', () => {
    const r = parseSurveyDefinition({
      schemaVersion: 1,
      title: 'T',
      pages: [
        { id: 'P2', questions: [q('Q1')] },
        { questions: [q('Q2')] },
        { id: '!!!', questions: [q('Q3')] },
        { id: 'P 2', questions: [q('Q4')] },
        { id: '  Page 1 – intro. ', questions: [q('Q6')] },
        { id: 'a'.repeat(80), questions: [q('Q5')] },
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const ids = r.definition.pages.map((p) => p.id);
    expect(ids[0]).toBe('P2');
    expect(new Set(ids.map((i) => i.toLowerCase())).size).toBe(ids.length);
    expect(ids[4]).toBe('Page_1_intro');
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });

  it('updates loops and blocks that name a renamed page, and fixes block and grid row IDs', () => {
    const r = parseSurveyDefinition({
      schemaVersion: 1,
      title: 'T',
      pages: [
        { id: 'Brand page', questions: [q('Q1')] },
        { id: 'Page two', questions: [q('Q2')] },
        {
          id: 'P3',
          questions: [
            {
              id: 'G1',
              type: 'grid',
              text: 'Rate',
              rows: [
                { id: 'row 1', label: 'A' },
                { id: 'row-1', label: 'B' },
              ],
              columns: [{ code: 1, label: 'Good' }],
            },
          ],
        },
      ],
      loops: [{ id: 'L1', pages: ['Brand page'], items: [{ code: 1, label: 'X' }] }],
      blocks: [{ id: 'Block one!', pages: ['Brand page', 'Page two'] }],
    });
    expect(r.ok, JSON.stringify(!r.ok && r.issues)).toBe(true);
    if (!r.ok) return;
    expect(r.definition.loops[0]!.pages).toEqual(['Brand_page']);
    expect(r.definition.blocks[0]!.pages).toEqual(['Brand_page', 'Page_two']);
    expect(r.definition.blocks[0]!.id).toBe('Block_one');
    const grid = r.definition.pages[2]!.questions[0] as { rows: Array<{ id: string; label: string }> };
    expect(grid.rows.map((x) => x.id)).toEqual(['row_1', 'row_1_2']);
  });

  it('returns the same object when nothing needs fixing, and leaves non-surveys alone', () => {
    const def = { schemaVersion: 1, title: 'T', pages: [{ id: 'P1', questions: [q('Q1')] }] };
    expect(repairIds(def)).toBe(def);
    expect(repairIds(null)).toBe(null);
    expect(repairIds('x')).toBe('x');
  });

  it('toPageId keeps letters, digits, _ and -', () => {
    expect(toPageId('Page 1 intro')).toBe('Page_1_intro');
    expect(toPageId('Page ')).toBe('Page_');
    expect(toPageId('Café')).toBe('Cafe');
  });
});
