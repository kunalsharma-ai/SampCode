import { describe, expect, it } from 'vitest';
import { questionSchema } from '@zapx/survey-schema';
import { autoAdvanceEligible, readyToAutoAdvance } from './autoadvance';
import type { DisplayQuestion } from './index';

const q = (raw: Record<string, unknown>) => questionSchema.parse({ text: 'Q', ...raw }) as DisplayQuestion;
const opts = [
  { code: 1, label: 'Yes' },
  { code: 2, label: 'No' },
];
const single = q({ id: 'S1', type: 'single', options: opts });
const cards = q({ id: 'S2', type: 'single', options: opts, display: 'cards' });
const dropdown = q({ id: 'S3', type: 'single', options: opts, display: 'dropdown' });
const nps = q({ id: 'N1', type: 'scale', nps: true });
const multi = q({ id: 'M1', type: 'multi', options: opts });
const open = q({ id: 'O1', type: 'open' });
const info = q({ id: 'I1', type: 'info' });

describe('auto-advance', () => {
  it('only single choice lists/cards and scales are eligible', () => {
    expect([single, cards, nps].every(autoAdvanceEligible)).toBe(true);
    expect([dropdown, multi, open].some(autoAdvanceEligible)).toBe(false);
  });

  it('moves on when everything in view is an eligible, answered question', () => {
    expect(readyToAutoAdvance([info, single], { S1: 1 }, {}, 'S1')).toBe(true);
    expect(readyToAutoAdvance([single, nps], { S1: 1 }, {}, 'S1')).toBe(false);
    expect(readyToAutoAdvance([single, nps], { S1: 1, N1: 9 }, {}, 'N1')).toBe(true);
  });

  it('never moves on when a multi, open or dropdown question is on screen', () => {
    expect(readyToAutoAdvance([single, multi], { S1: 1, M1: [1] }, {}, 'S1')).toBe(false);
    expect(readyToAutoAdvance([single, open], { S1: 1, O1: 'x' }, {}, 'S1')).toBe(false);
    expect(readyToAutoAdvance([dropdown], { S3: 1 }, {}, 'S3')).toBe(false);
    expect(readyToAutoAdvance([multi], { M1: [1] }, {}, 'M1')).toBe(false);
  });

  it('one question at a time only looks at the step on screen', () => {
    expect(readyToAutoAdvance([single, open], { S1: 1 }, {}, 'S1', 0)).toBe(true);
    expect(readyToAutoAdvance([single, open], { S1: 1, O1: 'x' }, {}, 'O1', 1)).toBe(false);
  });
});
