/** A new question of a core type with sample answers, as the builder adds it. */
import type { Option, Question, QuestionType } from '@zapx/survey-schema';

export function newQuestion(id: string, type: QuestionType): Question {
  const base = { id, text: 'New question', required: true, validations: [] };
  const opts: Option[] = [
    { code: 1, label: 'Option 1' },
    { code: 2, label: 'Option 2' },
  ];
  switch (type) {
    case 'single':
      return { ...base, type, options: opts, randomize: false };
    case 'multi':
      return { ...base, type, options: opts, randomize: false };
    case 'open':
      return { ...base, type, multiline: false, maxLength: 2000 };
    case 'numeric':
      return { ...base, type, integer: true, display: 'input' };
    case 'scale':
      return { ...base, type, min: 0, max: 10, nps: false, minLabel: 'Not at all likely', maxLabel: 'Extremely likely' };
    case 'ranking':
      return { ...base, type, options: [...opts, { code: 3, label: 'Option 3' }], randomize: true };
    case 'sum':
      return {
        ...base,
        type,
        options: [...opts, { code: 3, label: 'Option 3' }],
        randomize: false,
        total: 100,
        integer: true,
        unit: 'points',
      };
    case 'photo':
      return { ...base, type, text: 'Please take a photo' };
    case 'signature':
      return { ...base, type, text: 'Please sign to confirm' };
    case 'barcode':
      return { ...base, type, text: 'Scan the barcode on the pack', maxLength: 200 };
    case 'maxdiff':
      return {
        ...base,
        type,
        text: 'Which of these matters MOST and which LEAST to you?',
        options: Array.from({ length: 8 }, (_, i) => ({ code: i + 1, label: `Item ${i + 1}` })),
        itemsPerSet: 4,
        sets: 6,
        versions: 10,
        bestLabel: 'Most important',
        worstLabel: 'Least important',
      };
    case 'conjoint':
      return {
        ...base,
        type,
        text: 'If these were your only options, which would you choose?',
        attributes: [
          {
            id: 'price',
            label: 'Price',
            levels: [
              { code: 1, label: 'Low' },
              { code: 2, label: 'Medium' },
              { code: 3, label: 'High' },
            ],
          },
          {
            id: 'brand',
            label: 'Brand',
            levels: [
              { code: 1, label: 'Brand A' },
              { code: 2, label: 'Brand B' },
              { code: 3, label: 'Brand C' },
            ],
          },
        ],
        tasks: 8,
        conceptsPerTask: 3,
        versions: 10,
        noneOption: true,
        noneLabel: 'None of these',
      };
    case 'cardsort':
      return {
        ...base,
        type,
        text: 'Sort these cards into groups',
        options: [...opts.map((o, i) => ({ ...o, label: `Card ${i + 1}` })), { code: 3, label: 'Card 3' }],
        groups: [
          { code: 1, label: 'Group A' },
          { code: 2, label: 'Group B' },
        ],
        randomize: true,
        allowUnsorted: false,
      };
    case 'hotspot':
      return {
        ...base,
        type,
        text: 'Click the parts of the picture that catch your eye',
        imageAlt: '',
        regions: [{ code: 1, label: 'Area 1', x: 10, y: 10, w: 30, h: 20 }],
      };
    case 'eyetrack':
      return {
        ...base,
        type,
        text: 'Please look at the picture as you normally would',
        imageAlt: '',
        aois: [],
        durationSec: 8,
        maxErrorPct: 15,
        consentText:
          'This question uses your camera to estimate where you look at a picture. The video never leaves your device and is not recorded: only the estimated points on the picture are saved. You can skip it.',
      };
    case 'grid':
      return { ...base, type, rows: [{ id: 'r1', label: 'Item 1' }], columns: opts, randomizeRows: false };
    case 'info':
      return { id, type, text: 'Information text' };
  }
}
