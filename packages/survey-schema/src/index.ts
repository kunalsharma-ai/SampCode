/**
 * Canonical SampCode survey definition (schema version 1).
 *
 * This is the single source of truth for a questionnaire. The studio, the API, the respondent
 * runtime, QA and (later) AI, translation and the offline CAPI app all read and write this format.
 * Presentation concerns (themes, translations, device layouts) are layered on top and keyed by
 * question ID; they never change logic or answer codes.
 */
import { z } from 'zod';
import { repairIds } from './ids.js';
import { normalizeForeignSurvey } from './compat.js';
import { experienceSchema } from './experience.js';

/** Variable names: start with a letter, then letters, digits or underscores (e.g. Q1, S2a, AGE). */
export const VARIABLE_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** Reserved words of the logic expression language; they cannot be used as variable names. */
export const RESERVED_WORDS = ['and', 'or', 'not', 'in', 'true', 'false', 'null'] as const;

const variableName = z
  .string()
  .regex(VARIABLE_NAME, 'Must start with a letter and contain only letters, digits or _ (max 64)')
  .refine((v) => !(RESERVED_WORDS as readonly string[]).includes(v.toLowerCase()), {
    message: 'Reserved word',
  });

/** An expression in the SampCode logic language, e.g. `Q1 == 2 and AGE >= 18`. */
const expression = z.string().min(1).max(2000);

// ---- Media (Milestone 11) --------------------------------------------------------------------------
// Media are uploaded to SampCode and referenced by id. External URLs are not allowed: they would leak
// respondents' network addresses to third parties and could change after the survey is approved.

export const MEDIA_KINDS = ['image', 'video', 'audio'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
/** Id of an uploaded media file (served at /api/public/media/:id). */
export const MEDIA_ID = /^[A-Za-z0-9_-]{10,64}$/;

export const mediaRefSchema = z.object({
  kind: z.enum(MEDIA_KINDS),
  id: z.string().regex(MEDIA_ID, 'Upload the file in the studio'),
  /** Text alternative: required for images, describes the content for screen readers. */
  alt: z.string().max(300).default(''),
  caption: z.string().max(500).optional(),
});
export type MediaRef = z.infer<typeof mediaRefSchema>;

/** Media shown with a question or information element (an ad, a pack shot, a concept, an audio clip). */
export const questionMediaSchema = mediaRefSchema.extend({
  /** Video and audio: the respondent must play it to the end before continuing (the Next button waits). */
  requireComplete: z.boolean().default(false),
});
export type QuestionMedia = z.infer<typeof questionMediaSchema>;

export const optionSchema = z.object({
  /** Answer code stored in the data. Stable across languages and themes. */
  code: z.number().int(),
  label: z.string().min(1),
  /** Keep this option in place when the list is randomized (e.g. "Other", "None"). */
  anchor: z.boolean().optional(),
  /** Multiple choice only: selecting this option clears and blocks all others (e.g. "None"). */
  exclusive: z.boolean().optional(),
  /** Image choice: a picture shown with (or instead of) the label. The label stays the alternative text. */
  image: z.string().regex(MEDIA_ID).optional(),
  /**
   * Answer icon (ADR 0102): an icon id of the survey icon set, or "none" for no icon. Empty: the icon that matches
   * the answer text, when the survey's brand design shows answer icons.
   */
  icon: z
    .string()
    .regex(/^[a-z0-9-]{1,40}$/)
    .optional(),
});
export type Option = z.infer<typeof optionSchema>;

const validationRule = z.object({
  /** Must evaluate to true for the answer to be accepted. */
  expr: expression,
  message: z.string().min(1),
});
export type ValidationRule = z.infer<typeof validationRule>;

/**
 * Dynamic answer list (carry forward): offer only the options the respondent chose (or did not
 * choose) at an earlier single, multiple choice or ranking question. Codes are matched; options whose
 * code is not in the source question (such as "None of these") are always offered.
 */
export const optionsFromSchema = z.object({
  question: variableName,
  include: z.enum(['selected', 'not_selected']).default('selected'),
});
export type OptionsFrom = z.infer<typeof optionsFromSchema>;

const baseQuestion = {
  id: variableName,
  /** Question text. Supports piping with {{VAR}} (e.g. "You said {{Q1}}"). */
  text: z.string().min(1),
  /** Optional instruction shown under the question text. */
  help: z.string().optional(),
  /** Show the question only when this expression is true. */
  condition: expression.optional(),
  required: z.boolean().default(true),
  validations: z.array(validationRule).default([]),
  /** Image, video or audio shown above the answers. */
  media: questionMediaSchema.optional(),
  /**
   * Custom HTML for the question text (client feedback 2026-11). Rendered through a strict allow-list
   * (formatting, lists, tables, line breaks; no scripts, links, forms, frames or external images),
   * with piped answers escaped. The plain `text` stays the accessible name, the translation source
   * and the fallback where HTML cannot be rendered.
   */
  html: z.string().max(20000).optional(),
  /** The question library type this question was created from (e.g. `likert`, `nps`); see QUESTION_CATALOG. */
  catalogType: z.string().max(60).optional(),
  /** Custom message when a required question is left empty (instead of the standard one). */
  requiredMessage: z.string().max(300).optional(),
};

/** A regular expression that compiles (checked when the survey is saved). */
const regexSource = z
  .string()
  .max(300)
  .refine((v) => {
    try {
      new RegExp(v);
      return true;
    } catch {
      return false;
    }
  }, 'Not a valid regular expression');

/** An answer outside the normal answers ("Don't know", "Prefer not to say"), stored as its own code. */
export const dontKnowSchema = z.object({ code: z.number().int(), label: z.string().min(1).max(200) });
export type DontKnow = z.infer<typeof dontKnowSchema>;

/** Open text formats: how the answer box looks and what it accepts. */
export const OPEN_FORMATS = ['text', 'email', 'phone', 'date', 'time', 'datetime', 'location'] as const;
export type OpenFormat = (typeof OPEN_FORMATS)[number];

export const singleQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('single'),
  options: z.array(optionSchema).min(1),
  randomize: z.boolean().default(false),
  optionsFrom: optionsFromSchema.optional(),
  /**
   * list: radio buttons (default); dropdown: a select box; search: a dropdown you can type in to find
   * an option (long lists such as countries or brands); cards: large picture or icon tiles.
   */
  display: z.enum(['list', 'dropdown', 'search', 'cards']).optional(),
  /** Answer icons for this question (ADR 0102); false turns them off here even when the design shows them. */
  answerIcons: z.boolean().optional(),
});

export const multiQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('multi'),
  options: z.array(optionSchema).min(1),
  randomize: z.boolean().default(false),
  optionsFrom: optionsFromSchema.optional(),
  minSelected: z.number().int().min(0).optional(),
  maxSelected: z.number().int().min(1).optional(),
  /** list: checkboxes (default); dropdown: a compact multi-select dropdown; cards: large tiles. */
  display: z.enum(['list', 'dropdown', 'cards']).optional(),
  /** Answer icons for this question (ADR 0102); false turns them off here even when the design shows them. */
  answerIcons: z.boolean().optional(),
});

export const openQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('open'),
  multiline: z.boolean().default(false),
  maxLength: z.number().int().min(1).max(10000).default(2000),
  /** What the box accepts: free text (default), an email address, a phone number, a date, a time or both. */
  format: z.enum(OPEN_FORMATS).optional(),
  /** Fewest characters accepted (after trimming). */
  minLength: z.number().int().min(1).max(10000).optional(),
  /** The answer must match this regular expression (e.g. a postcode or a member number). */
  pattern: regexSource.optional(),
  /** Message shown when the answer does not match `pattern`. */
  patternMessage: z.string().max(300).optional(),
  /** Hint shown inside the empty box. */
  placeholder: z.string().max(200).optional(),
  /** Earliest and latest accepted date (format date or datetime), as YYYY-MM-DD. */
  minDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  maxDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  /** Exclusive answer instead of typing ("Don't know"), stored as its code. */
  dontKnow: dontKnowSchema.optional(),
});

export const numericQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('numeric'),
  min: z.number().optional(),
  max: z.number().optional(),
  integer: z.boolean().default(true),
  unit: z.string().optional(),
  /** slider: a slider between min and max (both required), moved in `step`s. */
  display: z.enum(['input', 'slider']).default('input'),
  step: z.number().positive().optional(),
  /** Slider end labels. */
  minLabel: z.string().max(200).optional(),
  maxLabel: z.string().max(200).optional(),
  /** Exclusive answer instead of a number ("Don't know"), stored as its code (pick one outside min-max). */
  dontKnow: dontKnowSchema.optional(),
  /** Hint shown inside the empty box. */
  placeholder: z.string().max(200).optional(),
});

/** Rating scale or NPS: one whole number between min and max, shown as a row of buttons. */
export const scaleQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('scale'),
  min: z.number().int().min(-10).max(10).default(0),
  max: z.number().int().min(1).max(20).default(10),
  minLabel: z.string().max(200).optional(),
  maxLabel: z.string().max(200).optional(),
  /** Net Promoter Score: 0-10, analysis reports promoters (9-10), passives and detractors (0-6). */
  nps: z.boolean().default(false),
  /** An answer outside the scale, such as "Don't know", stored as its own code. */
  dontKnow: dontKnowSchema.optional(),
  /** buttons: a row of numbered buttons (default); stars: star rating; emoji: faces from unhappy to happy. */
  display: z.enum(['buttons', 'stars', 'emoji']).optional(),
});

/** Ranking: put the options in order. Stored as the codes in rank order (first = rank 1). */
export const rankingQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('ranking'),
  options: z.array(optionSchema).min(2).max(30),
  randomize: z.boolean().default(false),
  optionsFrom: optionsFromSchema.optional(),
  /** Rank only the top N (default: all options). */
  rankCount: z.number().int().min(1).max(30).optional(),
});

/** Constant sum: share a total (100 points, 10 visits, a budget) across the options. Stored as code -> amount. */
export const sumQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('sum'),
  options: z.array(optionSchema).min(2).max(30),
  randomize: z.boolean().default(false),
  total: z.number().positive().max(1_000_000).default(100),
  integer: z.boolean().default(true),
  unit: z.string().max(20).optional(),
});

export const gridRowSchema = z.object({
  /** Row variable suffix; the stored variable is `<questionId>_<rowId>` (e.g. Q5_r1). */
  id: z.string().regex(/^[A-Za-z0-9_]{1,32}$/),
  label: z.string().min(1),
});
export type GridRow = z.infer<typeof gridRowSchema>;

export const gridQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('grid'),
  rows: z.array(gridRowSchema).min(1),
  /** Columns shared by every row (one choice per row, or several when `multiple` is on). */
  columns: z.array(optionSchema).min(1),
  randomizeRows: z.boolean().default(false),
  /**
   * Multiple answer grid: checkboxes, so each row can take several columns. Stored as
   * rowId -> column codes (sorted). A column marked `exclusive` (e.g. "None") clears the others in its row.
   */
  multiple: z.boolean().optional(),
});

/**
 * Card sort: the respondent sorts cards (options) into groups (an open card sort uses fixed groups
 * here; open naming of groups is not supported). Stored as card code -> group code, like a grid.
 */
export const cardSortQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('cardsort'),
  options: z.array(optionSchema).min(2).max(60),
  groups: z.array(optionSchema).min(2).max(20),
  randomize: z.boolean().default(true),
  /** Allow cards to be left unsorted. Off: every card must be put in a group. */
  allowUnsorted: z.boolean().default(false),
});

export const hotspotRegionSchema = z.object({
  code: z.number().int(),
  label: z.string().min(1),
  /** Position and size in percent of the image (0-100), so regions scale with the picture. */
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  w: z.number().min(1).max(100),
  h: z.number().min(1).max(100),
});
export type HotspotRegion = z.infer<typeof hotspotRegionSchema>;

/**
 * Image hot-spot: the respondent picks areas of a picture (a pack, an ad, a shelf, a web page).
 * Each region has a code and a label, so the answer is stored like a multiple choice (region codes)
 * and the label doubles as the accessible name of the region's button.
 */
export const hotspotQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('hotspot'),
  /** The picture (uploaded in the studio). Publishing requires one. */
  image: z.string().regex(MEDIA_ID, 'Upload the image in the studio').optional(),
  imageAlt: z.string().max(300).default(''),
  regions: z.array(hotspotRegionSchema).min(1).max(40),
  minSelected: z.number().int().min(0).optional(),
  maxSelected: z.number().int().min(1).optional(),
});

/**
 * Photo (Milestone 12): the respondent or interviewer takes or chooses a picture (a receipt, a shelf,
 * a product at home). The answer is a capture reference; the file itself is private to the
 * organization and never shown to other respondents.
 */
export const photoQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('photo'),
});

/**
 * Signature (blueprint phase 3): the respondent signs on screen with a finger, pen or mouse. The answer
 * is the drawing itself as strokes on a 1000 x 400 grid ("x,y x,y;x,y ..."), small enough to keep with
 * the answers. A signature shows that someone drew on the screen: it is not a qualified electronic
 * signature and does not identify the signer.
 */
export const signatureQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('signature'),
});

/** Strokes of a signature: "x,y x,y;x,y x,y" with integers on a 1000 x 400 grid. */
export const SIGNATURE_PATTERN = /^\d{1,4},\d{1,3}( \d{1,4},\d{1,3})*(;\d{1,4},\d{1,3}( \d{1,4},\d{1,3})*)*$/;
export const SIGNATURE_MAX_LENGTH = 24_000;

/**
 * Barcode or QR code (blueprint phase 3): the interviewer or respondent scans a code with the camera
 * where the browser can read codes (BarcodeDetector), or types it. The answer is the code's text.
 */
export const barcodeQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('barcode'),
  /** Optional regular expression the code must match (for example a 13-digit EAN: ^\d{13}$). */
  pattern: z
    .string()
    .max(200)
    .refine((v) => {
      try {
        new RegExp(v);
        return true;
      } catch {
        return false;
      }
    }, 'Not a valid regular expression')
    .optional(),
  maxLength: z.number().int().min(1).max(500).default(200),
});

/**
 * MaxDiff (best-worst scaling, blueprint phase 4): the respondent sees several sets of items and picks
 * the best and the worst in each. The sets come from a balanced design computed from the question
 * (every item shown about equally often, pairs spread out), in `versions` variants assigned by the
 * respondent's seed. Stored as {v: version, b1: best code, w1: worst code, b2: ...}.
 */
export const maxDiffQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('maxdiff'),
  options: z.array(optionSchema).min(4).max(40),
  itemsPerSet: z.number().int().min(3).max(6).default(4),
  sets: z.number().int().min(2).max(30).default(6),
  versions: z.number().int().min(1).max(50).default(10),
  bestLabel: z.string().min(1).max(60).default('Most important'),
  worstLabel: z.string().min(1).max(60).default('Least important'),
});

/**
 * Webcam eye tracking (blueprint, after phase 5). EXPERIMENTAL: the gaze is estimated in the
 * respondent's browser from the webcam (face landmarks, a short calibration), so it is approximate,
 * typically several percent of the screen, and it has not been validated on real webcams. Nothing
 * from the camera leaves the device: only the estimated gaze points on the picture are stored.
 *
 * The respondent first agrees (or skips), then calibrates by looking at dots, then sees the picture
 * for `durationSec`. Areas of interest (AOIs) are rectangles in percent of the picture, like hot-spot
 * regions. The answer is always stored, so skips and failures are counted:
 *   "declined" | "unavailable" | "no_face" | "calibration_failed"
 *   "recorded|<error in tenths of a percent>|<duration ms>|<t>,<x>,<y> <t>,- ..."
 * where x and y are thousandths of the picture's width and height, and "-" is a moment with no gaze
 * on the picture (looking away, or no face found).
 */
export const eyeTrackQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('eyetrack'),
  /** The picture (uploaded in the studio). Publishing requires one. */
  image: z.string().regex(MEDIA_ID, 'Upload the image in the studio').optional(),
  imageAlt: z.string().max(300).default(''),
  aois: z.array(hotspotRegionSchema).max(20).default([]),
  durationSec: z.number().int().min(3).max(30).default(8),
  /** Recordings whose measured calibration error is above this (percent of the screen) are left out of results. */
  maxErrorPct: z.number().min(2).max(40).default(15),
  consentText: z
    .string()
    .min(1)
    .max(1000)
    .default(
      'This question uses your camera to estimate where you look at a picture. The video never leaves your device and is not recorded: only the estimated points on the picture are saved. You can skip it.',
    ),
});

export const EYETRACK_STATUSES = ['recorded', 'declined', 'unavailable', 'no_face', 'calibration_failed'] as const;
export type EyeTrackStatus = (typeof EYETRACK_STATUSES)[number];
export const EYETRACK_MAX_LENGTH = 40_000;
export interface GazeSample {
  /** Milliseconds since the picture appeared. */
  t: number;
  /** Thousandths of the picture's width and height; null when the gaze was not on the picture. */
  x: number | null;
  y: number | null;
}
export interface EyeTrackAnswer {
  status: EyeTrackStatus;
  /** Measured calibration error, percent of the screen (recorded only). */
  errorPct?: number;
  durationMs?: number;
  samples?: GazeSample[];
}

/** Read a stored eye-tracking answer; null when it is not one. */
export function parseEyeTrack(v: unknown): EyeTrackAnswer | null {
  if (typeof v !== 'string' || v.length > EYETRACK_MAX_LENGTH) return null;
  if (v === 'declined' || v === 'unavailable' || v === 'no_face' || v === 'calibration_failed') return { status: v };
  const parts = v.split('|');
  if (parts.length !== 4 || parts[0] !== 'recorded') return null;
  const err = Number(parts[1]);
  const dur = Number(parts[2]);
  if (!Number.isInteger(err) || err < 0 || err > 1000 || !Number.isInteger(dur) || dur < 0 || dur > 60_000) return null;
  const samples: GazeSample[] = [];
  let last = -1;
  for (const s of parts[3] ? parts[3].split(' ') : []) {
    const m = /^(\d{1,5}),(?:(\d{1,4}),(\d{1,4})|-)$/.exec(s);
    if (!m) return null;
    const t = Number(m[1]);
    if (t < last || t > dur + 1000) return null;
    last = t;
    if (m[2] === undefined) samples.push({ t, x: null, y: null });
    else {
      const x = Number(m[2]);
      const y = Number(m[3]);
      if (x > 1000 || y > 1000) return null;
      samples.push({ t, x, y });
    }
  }
  return { status: 'recorded', errorPct: err / 10, durationMs: dur, samples };
}

/** Write an eye-tracking answer in its stored form. */
export function formatEyeTrack(a: EyeTrackAnswer): string {
  if (a.status !== 'recorded') return a.status;
  const pts = (a.samples ?? [])
    .map((s) => (s.x === null || s.y === null ? `${Math.round(s.t)},-` : `${Math.round(s.t)},${Math.round(s.x)},${Math.round(s.y)}`))
    .join(' ');
  return `recorded|${Math.round((a.errorPct ?? 0) * 10)}|${Math.round(a.durationMs ?? 0)}|${pts}`;
}

export const conjointLevelSchema = z.object({ code: z.number().int(), label: z.string().min(1).max(200) });
export const conjointAttributeSchema = z.object({
  id: variableName,
  label: z.string().min(1).max(120),
  levels: z.array(conjointLevelSchema).min(2).max(9),
});

/**
 * Choice-based conjoint (CBC, blueprint phase 4): in each task the respondent picks one of several
 * product concepts (one level of each attribute), or none when offered. Concepts come from a
 * level-balanced design with minimal overlap, in `versions` variants. Stored as {v: version, t1:
 * chosen concept 1..n (0 = none), t2: ...}.
 */
export const conjointQuestionSchema = z.object({
  ...baseQuestion,
  type: z.literal('conjoint'),
  attributes: z.array(conjointAttributeSchema).min(2).max(8),
  tasks: z.number().int().min(2).max(20).default(8),
  conceptsPerTask: z.number().int().min(2).max(4).default(3),
  versions: z.number().int().min(1).max(50).default(10),
  noneOption: z.boolean().default(true),
  noneLabel: z.string().min(1).max(80).default('None of these'),
});

/** Reference to a captured photo or recording, unique within one interview. */
export const CAPTURE_REF = /^[A-Za-z0-9_-]{8,64}$/;

export const infoElementSchema = z.object({
  id: variableName,
  type: z.literal('info'),
  text: z.string().min(1),
  condition: expression.optional(),
  media: questionMediaSchema.optional(),
  html: z.string().max(20000).optional(),
  catalogType: z.string().max(60).optional(),
});

export const questionSchema = z.discriminatedUnion('type', [
  singleQuestionSchema,
  multiQuestionSchema,
  openQuestionSchema,
  numericQuestionSchema,
  gridQuestionSchema,
  scaleQuestionSchema,
  rankingQuestionSchema,
  sumQuestionSchema,
  cardSortQuestionSchema,
  hotspotQuestionSchema,
  photoQuestionSchema,
  signatureQuestionSchema,
  barcodeQuestionSchema,
  maxDiffQuestionSchema,
  conjointQuestionSchema,
  eyeTrackQuestionSchema,
  infoElementSchema,
]);
export type Question = z.infer<typeof questionSchema>;
export type QuestionInput = z.input<typeof questionSchema>;
export type QuestionType = Question['type'];
export type SingleQuestion = z.infer<typeof singleQuestionSchema>;
export type MultiQuestion = z.infer<typeof multiQuestionSchema>;
export type OpenQuestion = z.infer<typeof openQuestionSchema>;
export type NumericQuestion = z.infer<typeof numericQuestionSchema>;
export type GridQuestion = z.infer<typeof gridQuestionSchema>;
export type InfoElement = z.infer<typeof infoElementSchema>;
export type ScaleQuestion = z.infer<typeof scaleQuestionSchema>;
export type RankingQuestion = z.infer<typeof rankingQuestionSchema>;
export type SumQuestion = z.infer<typeof sumQuestionSchema>;
export type PhotoQuestion = z.infer<typeof photoQuestionSchema>;
export type SignatureQuestion = z.infer<typeof signatureQuestionSchema>;
export type BarcodeQuestion = z.infer<typeof barcodeQuestionSchema>;
export type MaxDiffQuestion = z.infer<typeof maxDiffQuestionSchema>;
export type ConjointQuestion = z.infer<typeof conjointQuestionSchema>;
export type ConjointAttribute = z.infer<typeof conjointAttributeSchema>;
export type CardSortQuestion = z.infer<typeof cardSortQuestionSchema>;
export type HotspotQuestion = z.infer<typeof hotspotQuestionSchema>;
export type EyeTrackQuestion = z.infer<typeof eyeTrackQuestionSchema>;

/** Codes a scale question can store: every point of the scale, plus "don't know" when offered. */
export function scaleCodes(q: Pick<ScaleQuestion, 'min' | 'max' | 'dontKnow'>): number[] {
  const out: number[] = [];
  for (let i = q.min; i <= q.max; i++) out.push(i);
  if (q.dontKnow) out.push(q.dontKnow.code);
  return out;
}

/** Media ids used anywhere in a definition (question media and option images). */
export function mediaIdsOf(def: { pages: Array<{ questions: Question[]; image?: MediaRef }>; welcomeImage?: MediaRef }): string[] {
  const ids = new Set<string>();
  if (def.welcomeImage) ids.add(def.welcomeImage.id);
  for (const p of def.pages) {
    if (p.image) ids.add(p.image.id);
    for (const q of p.questions) {
      if (q.media) ids.add(q.media.id);
      if ((q.type === 'hotspot' || q.type === 'eyetrack') && q.image) ids.add(q.image);
      if ('options' in q) for (const o of q.options) if (o.image) ids.add(o.image);
    }
  }
  return [...ids];
}

export const pageSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'Page ID can only use letters, digits, _ and - (no spaces), up to 64 characters'),
  /** Page title, shown at the top of the page above its questions. */
  title: z.string().optional(),
  /** Page description (Kunal, 2026-12-17): text under the title, above the questions. */
  description: z.string().max(5000).optional(),
  /** Optional picture at the top of the page (a company logo, a product shot…), from the survey's media. */
  image: mediaRefSchema.extend({ kind: z.literal('image') }).optional(),
  /** Show the page only when this expression is true. */
  condition: expression.optional(),
  /**
   * Section cover (ADR 0105): respondents first see a cover screen with the page title, description and an
   * icon, then the questions. `kicker` is the small line above the title ("Part 2", "About your car").
   */
  section: z
    .object({
      cover: z.boolean().default(false),
      icon: z
        .string()
        .regex(/^[a-z0-9-]{1,40}$/)
        .optional(),
      kicker: z.string().max(60).optional(),
    })
    .optional(),
  questions: z.array(questionSchema).min(1),
});
export type Page = z.infer<typeof pageSchema>;

/**
 * Blueprint phase 4: a reusable block in the question bank, one or more pages with their questions
 * (a standard demographics section, say). Inserted into a survey with its names made free there.
 */
export const bankBlockSchema = z.preprocess(repairIds, z.object({ pages: z.array(pageSchema).min(1).max(20) }));
export type BankBlock = z.infer<typeof bankBlockSchema>;

/** Final statuses a respondent can reach. Each maps to a vendor redirect. */
/** The same eight statuses as PROJEXA. `partial` = abandoned; `technical_error` = SampCode could not continue. */
export const OUTCOME_STATUSES = [
  'complete',
  'terminate',
  'quota_full',
  'quality_fail',
  'security_reject',
  'duplicate',
  'partial',
  'technical_error',
] as const;
export type OutcomeStatus = (typeof OUTCOME_STATUSES)[number];

export const terminationSchema = z.object({
  id: variableName,
  /** Evaluated after every page; when true the respondent ends with `status`. */
  condition: expression,
  status: z.enum(['terminate', 'quality_fail']).default('terminate'),
  label: z.string().optional(),
  /**
   * Text the respondent reads on the end page when this rule ends the interview (Kunal 2027-01-01). Empty: the
   * standard "you do not qualify" system message. Translatable like every other survey text.
   */
  message: z.string().max(2000).optional(),
});
export type Termination = z.infer<typeof terminationSchema>;

export const quotaSchema = z.object({
  id: variableName,
  label: z.string().optional(),
  /** Respondents matching this expression count toward the quota. */
  condition: expression,
  /** Number of completes allowed. */
  target: z.number().int().min(0),
  /**
   * Blueprint phase 4, least-fill quota balancing: quotas with the same group are alternatives. A
   * respondent who matches several counts toward only one of them, the least filled (count as a
   * share of target) that still has room, and is over quota only when every one they match is full.
   * Typical use: brand quotas where a respondent aware of several brands is assigned one.
   */
  group: variableName.optional(),
});
export type Quota = z.infer<typeof quotaSchema>;

// ---- Survey flow: loops, blocks and calculated variables (blueprint phase 1) ---------------------

const PAGE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export const loopItemSchema = z.object({
  /** Becomes the suffix of every looped variable (Q5 -> Q5_3). */
  code: z.number().int().min(0).max(99999),
  label: z.string().min(1),
});
export type LoopItem = z.infer<typeof loopItemSchema>;

/**
 * Loop (Loop & Merge): a run of consecutive pages asked once per item. Each pass gets its own
 * variables (`Q5_<code>`) so the data stays one row per respondent. `{{LOOPID}}` in text pipes the
 * item's label, and the loop id in logic is the item's code. With `source`, the items are the options
 * of that single or multiple choice question and a pass is only asked for the options chosen.
 */
export const loopSchema = z.object({
  id: variableName,
  label: z.string().max(200).optional(),
  pages: z.array(z.string().regex(PAGE_ID)).min(1).max(50),
  source: variableName.optional(),
  items: z.array(loopItemSchema).max(100).default([]),
});
export type Loop = z.infer<typeof loopSchema>;

/**
 * Block: consecutive pages shown in a random order per respondent (seeded, so a respondent who
 * resumes sees the same order). `pick` shows only that many of the pages (a random subset), which is
 * how balanced incomplete designs are set up.
 */
export const blockSchema = z.object({
  id: z.string().regex(PAGE_ID),
  label: z.string().max(200).optional(),
  pages: z.array(z.string().regex(PAGE_ID)).min(2).max(100),
  randomize: z.boolean().default(true),
  pick: z.number().int().min(1).optional(),
  /**
   * How `pick` chooses pages: `random` (seeded per respondent), or `least_fill` (the pages shown
   * least so far, counted by the server; offline CAPI interviews fall back to random).
   */
  balance: z.enum(['random', 'least_fill']).default('random'),
});
export type Block = z.infer<typeof blockSchema>;

/**
 * URL variable (embedded data): a value passed on the survey link, e.g. `&seg=B2B`, stored with the
 * response and usable in logic, quotas and piping like an answer. Never shown to the respondent as
 * a question. `numeric` turns the value into a number (empty when it is not one).
 */
export const urlVariableSchema = z.object({
  id: variableName,
  /** Link parameter name. */
  param: z.string().regex(/^[A-Za-z0-9_.-]{1,64}$/, 'Letters, digits, _ . - only'),
  label: z.string().max(200).optional(),
  numeric: z.boolean().default(false),
});
export type UrlVariable = z.infer<typeof urlVariableSchema>;

/** Link parameters the platform uses itself; URL variables cannot read them. */
export const RESERVED_LINK_PARAMS = ['vid', 'uid', 'cc', 'sig', 'exp', 'test', 'tsig', 'lang'];

/** The answers a respondent's link parameters give the survey's URL variables. */
export function urlVariableAnswers(def: { urlVariables?: UrlVariable[] }, params: Record<string, string>): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const v of def.urlVariables ?? []) {
    const raw = params[v.param];
    if (raw === undefined || raw === '') continue;
    const text = raw.slice(0, 500);
    if (v.numeric) {
      const n = Number(text);
      if (Number.isFinite(n)) out[v.id] = n;
    } else out[v.id] = text;
  }
  return out;
}

/**
 * Calculated variable (derived / embedded variable): a value worked out from answers with the logic
 * language, usable in conditions, quotas, piping and exported as its own column.
 * Example: `{ id: 'SEG', expr: 'AGE >= 35 and INCOME >= 4' }`.
 */
export const variableSchema = z.object({
  id: variableName,
  label: z.string().max(200).optional(),
  expr: expression,
});
export type CalculatedVariable = z.infer<typeof variableSchema>;

/**
 * Recode (derived variable for analysis, blueprint phase 4): groups the values of one analysis
 * variable into new categories, e.g. AGE 18-34 / 35-54 / 55+, or top-2 box of a scale. The source
 * is an analysis variable id: a question, a grid row (GRID_row), a ranking or sum item, a calculated
 * variable, a system variable (vendor, mode...) or an earlier recode. Answers are never changed;
 * the recode is worked out when tables are run and in exports, and lists its lineage.
 */
export const recodeGroupSchema = z
  .object({
    code: z.number().int(),
    label: z.string().min(1).max(200),
    /** Source codes (or text values) that fall in this group. */
    values: z
      .array(z.union([z.number(), z.string().max(100)]))
      .max(200)
      .optional(),
    /** Numeric range, inclusive. */
    min: z.number().optional(),
    max: z.number().optional(),
  })
  .refine((g) => (g.values?.length ?? 0) > 0 || g.min !== undefined || g.max !== undefined, {
    message: 'A group needs values or a range.',
  })
  .refine((g) => g.min === undefined || g.max === undefined || g.min <= g.max, { message: 'The range minimum is above its maximum.' });
export const recodeSchema = z
  .object({
    id: variableName,
    label: z.string().max(200).optional(),
    source: z.string().min(1).max(100),
    groups: z.array(recodeGroupSchema).min(1).max(50),
    /** Group for answered values that match no group; left out (missing) when absent. */
    otherwise: z.object({ code: z.number().int(), label: z.string().min(1).max(200) }).optional(),
  })
  .refine(
    (r) =>
      new Set([...r.groups.map((g) => g.code), ...(r.otherwise ? [r.otherwise.code] : [])]).size ===
      r.groups.length + (r.otherwise ? 1 : 0),
    {
      message: 'Group codes must be unique.',
    },
  );
export type Recode = z.infer<typeof recodeSchema>;

/**
 * Cleaning rule (blueprint phase 5): an edit or impute rule applied when data is analysed or
 * exported. Stored answers are never changed; the cleaned value is worked out each time, and the
 * rules each record went through are listed. Rules run in order, so a later rule sees earlier edits.
 * - set: give the target this value when `when` holds (e.g. recode an impossible age to blank).
 * - clear: blank the target when `when` holds (e.g. a speeder's open answer).
 * - impute: fill a blank target with the mean, median or most common answer of the records that
 *   answered it (computed over the data being analysed).
 */
export const cleaningRuleSchema = z
  .object({
    id: variableName,
    label: z.string().max(200).optional(),
    /** Records the rule applies to (an expression over answers and variables); every record when empty. */
    when: expression.optional(),
    /** A question id whose answer is a single value (single choice, number, scale, text). */
    target: z.string().min(1).max(100),
    action: z.enum(['set', 'clear', 'impute']),
    value: z.union([z.number(), z.string().max(500)]).optional(),
    method: z.enum(['mean', 'median', 'mode']).optional(),
  })
  .refine((r) => r.action !== 'set' || r.value !== undefined, { message: 'A set rule needs a value.' })
  .refine((r) => r.action !== 'impute' || r.method !== undefined, { message: 'An impute rule needs a method (mean, median or mode).' });
export type CleaningRule = z.infer<typeof cleaningRuleSchema>;

// ---- Data quality (Milestone 5) -----------------------------------------------------------------
// Quality settings are part of the versioned definition: an in-survey quality reject changes where a
// respondent is redirected, so it is published, diffed and reviewed like any other logic.

export const qualityCheckSchema = z.object({
  id: variableName,
  /** When true for a completed interview, the check fails (e.g. `ATTN != 3`). Uses the logic language. */
  condition: expression,
  label: z.string().max(200).optional(),
  /** Points taken off the quality score when the check fails. */
  weight: z.number().int().min(1).max(100).default(20),
});
export type QualityCheck = z.infer<typeof qualityCheckSchema>;

export const qualitySettingsSchema = z.object({
  /** Score every complete and record the reasons. Off: no score, no review queue, no in-survey rejects. */
  enabled: z.boolean().default(true),
  /** Hard floor: an interview faster than this many seconds is a speeder. */
  minSeconds: z.number().int().min(0).max(36000).optional(),
  /** Relative speeder: faster than this share of the median length of interview (needs 20 completes). */
  speederRatio: z.number().min(0).max(1).default(0.4),
  /** Grids with at least this many rows are checked for straightlining (same column in every row). */
  straightlineMinRows: z.number().int().min(2).max(100).default(5),
  /** Open answers are checked for gibberish, very short answers and copies of other respondents' answers. */
  openEnds: z.boolean().default(true),
  /** Flag several completes from the same network (a keyed hash of the IP address, never the address). */
  sameNetwork: z.boolean().default(true),
  /**
   * Fraud signals (Milestone 12): automated browsers, the hidden honeypot field, pages answered with
   * no keyboard, pointer or touch input, pasted open answers, the same device as another complete,
   * and devices or networks the organization blocked.
   */
  fraud: z.boolean().default(true),
  /**
   * Countries respondents are expected to answer from (ISO 3166 two-letter codes). Checked against
   * the country the edge network reports (GEO_COUNTRY_HEADER); empty uses the vendor's cc parameter.
   */
  countries: z
    .array(z.string().regex(/^[A-Z]{2}$/, 'Use two-letter country codes such as GB'))
    .max(250)
    .default([]),
  /** Survey-specific checks, such as attention or consistency checks. */
  checks: z.array(qualityCheckSchema).max(50).default([]),
  /** Completes scoring below this go to the review queue. */
  reviewBelow: z.number().int().min(0).max(100).default(70),
  /**
   * Completes scoring below this end as quality_fail inside the survey (redirected as quality fail,
   * not counted toward quotas). 0 = never reject automatically; people decide in the review queue.
   */
  rejectBelow: z.number().int().min(0).max(100).default(0),
});
export type QualitySettings = z.infer<typeof qualitySettingsSchema>;

/**
 * Quality settings of a definition, with defaults. Versions published before Milestone 5 have no
 * `settings.quality`, so always read it through this function.
 */
export function qualitySettingsOf(def: { settings?: { quality?: unknown } }): QualitySettings {
  const parsed = qualitySettingsSchema.safeParse(def.settings?.quality ?? {});
  return parsed.success ? parsed.data : qualitySettingsSchema.parse({});
}

// ---- Face-to-face capture (Milestone 12) -----------------------------------------------------------

/** An area where CAPI interviews of a survey may take place: a circle around a point. */
export const geofenceSchema = z.object({
  label: z.string().min(1).max(80),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  /** Radius in metres. */
  radiusM: z.number().min(10).max(500_000),
});
export type Geofence = z.infer<typeof geofenceSchema>;

export const capiSettingsSchema = z.object({
  /** Record where CAPI interviews happen (start and end). required: an interview cannot start without a location. */
  gps: z.enum(['off', 'optional', 'required']).default('off'),
  /** consent: the interviewer asks the respondent before recording the interview's audio. Never recorded silently. */
  audio: z.enum(['off', 'consent']).default('off'),
  /** Blueprint phase 4: with audio consent, record the device camera too (asked in the same consent). */
  video: z.boolean().default(false),
  /** What the interviewer reads out to ask for consent to record. */
  consentText: z.string().max(1000).optional(),
  /**
   * Blueprint phase 3: where interviews may take place. An interview that starts outside every area
   * (or without a location while areas are set) is flagged for review; it is never thrown away.
   * Needs gps optional or required.
   */
  geofences: z.array(geofenceSchema).max(50).default([]),
  /** Keep a log of when the interviewer leaves the app or pauses during an interview. */
  interruptions: z.boolean().default(true),
});
export type CapiSettings = z.infer<typeof capiSettingsSchema>;

export const DEFAULT_RECORDING_CONSENT =
  'May I record the sound of this interview? It is only used to check the quality of my work, is kept securely and is not shared.';
export const DEFAULT_VIDEO_CONSENT =
  'May I record this interview with sound and video from this device? It is only used to check the quality of my work, is kept securely and is not shared.';

export function capiSettingsOf(def: { settings?: { capi?: unknown } }): CapiSettings {
  const parsed = capiSettingsSchema.safeParse(def.settings?.capi ?? {});
  return parsed.success ? parsed.data : capiSettingsSchema.parse({});
}

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #2f5bea');

/**
 * Longest rich content of a Welcome or Thank you page (issue #264), in characters. Pictures are embedded in it
 * as data URLs, so it is larger than plain text fields.
 */
export const RICH_PAGE_MAX = 400_000;
/** Background of a Welcome or Thank you page: a colour and/or an uploaded picture (PNG, JPEG or WebP). */
export const pageBackgroundSchema = z.object({
  color: hexColor.optional(),
  /** Text colour on this background, so text stays readable on a dark colour or picture. */
  textColor: hexColor.optional(),
  image: z
    .string()
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/, 'Background must be a PNG, JPEG or WebP image')
    .refine((v) => Math.floor(((v.length - v.indexOf(',') - 1) * 3) / 4) <= 600_000, 'Background must be 600 KB or smaller')
    .optional(),
});
export type PageBackground = z.infer<typeof pageBackgroundSchema>;

export const surveyIntroSchema = z.object({
  enabled: z.boolean().default(false),
  /** Heading of the welcome page; the survey title when empty. */
  title: z.string().max(300).optional(),
  /** Instructions, one per line; two or more lines are shown as a numbered list. */
  instructions: z.string().max(10000).optional(),
  /** Text of the Start button; the "Start survey" system message (translatable) when empty. */
  startLabel: z.string().max(80).optional(),
  /**
   * Designed content (issue #264): formatted text, links and pictures written in the visual editor or as HTML
   * with inline CSS. Shown under the heading; unsafe HTML is removed when it is shown (survey-renderer rich.ts).
   */
  content: z.string().max(RICH_PAGE_MAX).optional(),
  background: pageBackgroundSchema.optional(),
  /** Ready-made template the page started from (informational; the content is the author's to edit). */
  template: z.string().max(40).optional(),
});
export type SurveyIntro = z.infer<typeof surveyIntroSchema>;

/**
 * Thank you page (issue #264): a designed page shown to respondents who complete the survey, always last. Other
 * outcomes (screened out, over quota) keep their own end pages, and end links and redirects work as before.
 */
export const surveyOutroSchema = z.object({
  enabled: z.boolean().default(false),
  /** Heading; the standard "Thank you" end title when empty. */
  title: z.string().max(300).optional(),
  /** Designed content, as on the Welcome page; the thank-you text when empty. */
  content: z.string().max(RICH_PAGE_MAX).optional(),
  /** Optional button to a web page (e.g. the client's site). Only shown with a link. */
  buttonLabel: z.string().max(80).optional(),
  buttonUrl: z
    .string()
    .max(2000)
    .regex(/^https:\/\/[^\s/]+\.[^\s]+$/, 'The button link must be a web address starting with https://')
    .optional(),
  background: pageBackgroundSchema.optional(),
  template: z.string().max(40).optional(),
});
export type SurveyOutro = z.infer<typeof surveyOutroSchema>;

/** The Thank you page for completes, or null when the survey has none. */
export function outroPageOf(def: { outro?: SurveyOutro }): SurveyOutro | null {
  return def.outro?.enabled ? def.outro : null;
}

/** The welcome page to show before the first question, or null when the survey has none. */
export function introPageOf(def: { intro?: SurveyIntro }): SurveyIntro | null {
  return def.intro?.enabled ? def.intro : null;
}

/**
 * Instruction lines of the welcome page: one per non-empty line, without a typed bullet or number
 * ("- ", "• ", "1. ", "2) ") since the page numbers them itself.
 */
export function instructionLines(text: string | undefined): string[] {
  return (text ?? '')
    .split(/\r?\n/)
    .map((l) =>
      l
        .trim()
        .replace(/^(?:[-*•▪◦]|\d{1,3}[.)])\s+/, '')
        .trim(),
    )
    .filter(Boolean);
}

export const surveyDefinitionSchema = z.object({
  schemaVersion: z.literal(1),
  title: z.string().min(1),
  /** BCP 47 language tag of the source text. */
  language: z.string().default('en'),
  welcome: z.string().optional(),
  /** Picture shown with the welcome text on the first page (an uploaded survey image, e.g. a logo or banner). */
  welcomeImage: mediaRefSchema.extend({ kind: z.literal('image') }).optional(),
  /**
   * Welcome page (Kunal, 2026-12-25): a screen before the first question with a heading, the welcome
   * text and image, a list of instructions and a Start button. Off: the welcome text and image stay at
   * the top of the first page, as before.
   */
  intro: surveyIntroSchema.optional(),
  thankYou: z.string().optional(),
  /** Thank you page for completes (issue #264); off: the standard end page with the thank-you text. */
  outro: surveyOutroSchema.optional(),
  pages: z.array(pageSchema).min(1),
  terminations: z.array(terminationSchema).default([]),
  quotas: z.array(quotaSchema).default([]),
  loops: z.array(loopSchema).max(50).default([]),
  blocks: z.array(blockSchema).max(50).default([]),
  variables: z.array(variableSchema).max(200).default([]),
  recodes: z.array(recodeSchema).max(100).default([]),
  cleaning: z.array(cleaningRuleSchema).max(100).default([]),
  urlVariables: z.array(urlVariableSchema).max(100).default([]),
  settings: z
    .object({
      allowBack: z.boolean().default(false),
      showProgress: z.boolean().default(true),
      quality: qualitySettingsSchema.prefault({}),
      capi: capiSettingsSchema.prefault({}),
    })
    .prefault({}),
});
export type SurveyDefinition = z.infer<typeof surveyDefinitionSchema>;
export type SurveyDefinitionInput = z.input<typeof surveyDefinitionSchema>;

export interface SchemaIssue {
  path: string;
  message: string;
}

/**
 * Validate and normalize (apply defaults to) an untrusted survey definition. Internal IDs that break
 * the rules (a page ID with a space or punctuation, say) are made safe first, so they never stop a
 * save; titles, welcome text, question text and labels keep any character.
 */
export function parseSurveyDefinition(
  input: unknown,
): { ok: true; definition: SurveyDefinition; notes: string[] } | { ok: false; issues: SchemaIssue[] } {
  // Survey JSON from other tools ("text" questions, `conditions` lists, a `skipLogic` list…) is rewritten into
  // SampCode's form first; logic that cannot be read is reported, never dropped (see compat.ts).
  const compat = normalizeForeignSurvey(input);
  const result = surveyDefinitionSchema.safeParse(repairIds(compat.value));
  if (result.success && !compat.problems.length) return { ok: true, definition: result.data, notes: compat.notes };
  const issues: SchemaIssue[] = [...compat.problems];
  if (!result.success)
    for (const i of result.error.issues) {
      const path = i.path.join('.');
      // A condition the compatibility step already explained is not reported twice.
      const owner = path.replace(/\.condition$/, '');
      if (!compat.problems.some((x) => x.path === path || (owner !== path && x.path.startsWith(`${owner}.`))))
        issues.push({ path, message: i.message });
    }
  return { ok: false, issues };
}

/** Answer value shapes stored per question type. */
export type AnswerValue =
  | number // single, numeric
  | number[] // multi; ranking (codes in rank order); hotspot (region codes)
  | string // open; photo (capture reference); signature; barcode; eyetrack (see parseEyeTrack)
  | Record<string, number> // grid: rowId -> column code; sum: option code -> amount; cardsort: card -> group; maxdiff/conjoint: v, b1/w1 or t1
  | Record<string, number[]> // multiple answer grid: rowId -> column codes
  | null;

export type Answers = Record<string, AnswerValue>;

/** Iterate every question in page order. */
export function allQuestions(def: SurveyDefinition): Question[] {
  return def.pages.flatMap((p) => p.questions);
}

/** A minimal valid survey, used for new drafts. */
export function emptySurvey(title: string): SurveyDefinition {
  return surveyDefinitionSchema.parse({
    schemaVersion: 1,
    title,
    pages: [
      {
        id: 'P1',
        questions: [
          {
            id: 'Q1',
            type: 'single',
            text: 'Which of these best describes you?',
            options: [
              { code: 1, label: 'Option A' },
              { code: 2, label: 'Option B' },
            ],
          },
        ],
      },
    ],
  });
}

// ---- Presentation layer (Milestone 3) ---------------------------------------------------------
// Themes, translations and device settings are layered on top of the definition. They are keyed by
// question id and text key and can never change ids, answer codes or routing.

/** Logos are embedded as small data URLs (PNG, JPEG or WebP only; SVG can carry script). */
export const LOGO_MAX_BYTES = 200_000;
/** Exported for company logos too (Kunal 2026-12-31). */
export const logoDataUrl = z
  .string()
  .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/, 'Logo must be a PNG, JPEG or WebP image')
  .refine((v) => Math.floor(((v.length - v.indexOf(',') - 1) * 3) / 4) <= LOGO_MAX_BYTES, 'Logo must be 200 KB or smaller');

/**
 * Survey fonts. The first nine are style families (font stacks of fonts already on the respondent's device,
 * used by the design library). The named fonts (2026-12, ADR 0068) are either web-safe fonts found on almost
 * every computer and phone, or open-licence fonts that SampCode serves from its own site (/survey-fonts/),
 * so respondents' browsers never contact a third party. Labels and stacks: survey-renderer `SURVEY_FONTS`.
 */
export const THEME_STYLE_FONTS = ['system', 'humanist', 'rounded', 'serif', 'geometric', 'slab', 'mono', 'condensed', 'elegant'] as const;
export const THEME_WEB_SAFE_FONTS = [
  'arial',
  'helvetica',
  'verdana',
  'tahoma',
  'trebuchet',
  'georgia',
  'times',
  'garamond',
  'courier',
] as const;
export const THEME_HOSTED_FONTS = [
  'inter',
  'roboto',
  'open-sans',
  'lato',
  'montserrat',
  'poppins',
  'nunito',
  'source-sans',
  'merriweather',
  'playfair',
] as const;
export const THEME_FONTS = [...THEME_STYLE_FONTS, ...THEME_WEB_SAFE_FONTS, ...THEME_HOSTED_FONTS] as const;
/** How a background picture fills the page: cover (fill, may crop), contain (whole picture), repeat (tiles), center (once, own size). */
export const THEME_BACKGROUND_FITS = ['cover', 'contain', 'repeat', 'center'] as const;
export const THEME_MOTION = ['none', 'subtle', 'lively'] as const;
/**
 * How the respondent page is laid out (2026-12 design library):
 * classic: one card with the page's questions; cards: each question on its own card; focus: one
 * question at a time, large and centred; conversational: one question at a time as a chat; fullscreen:
 * edge to edge, large type; split: a branded side panel next to the questions (stacked on phones).
 */
export const THEME_LAYOUTS = ['classic', 'cards', 'focus', 'conversational', 'fullscreen', 'split'] as const;
export const THEME_BACKGROUNDS = ['solid', 'gradient', 'mesh', 'pattern', 'image'] as const;
export const THEME_CARDS = ['outlined', 'elevated', 'flat', 'glass', 'soft', 'depth'] as const;
export const THEME_DECORATIONS = ['none', 'orbs', 'waves', 'grid', 'dots', 'rings', 'aurora'] as const;
export const THEME_TRANSITIONS = ['rise', 'fade', 'slide', 'zoom'] as const;

/** Background pictures are embedded like logos (PNG, JPEG or WebP, at most 600 KB). */
export const BACKGROUND_MAX_BYTES = 600_000;
const backgroundDataUrl = z
  .string()
  .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/, 'Background must be a PNG, JPEG or WebP image')
  .refine((v) => Math.floor(((v.length - v.indexOf(',') - 1) * 3) / 4) <= BACKGROUND_MAX_BYTES, 'Background must be 600 KB or smaller');

/**
 * Longest survey footer in characters, HTML tags included. Raised from 400 to 1000 when footers could hold
 * HTML and links (ADR 0065), since a link's tag and address take room.
 */
export const SURVEY_FOOTER_MAX = 1000;

export const themeSchema = z.object({
  preset: z.string().max(40).default('zapx'),
  /** Buttons, selected answers, progress. */
  accent: hexColor.default('#2f5bea'),
  background: hexColor.default('#f6f7fb'),
  surface: hexColor.default('#ffffff'),
  text: hexColor.default('#1b1f2a'),
  /**
   * light (default): every respondent sees exactly these colours, whatever their device's dark mode.
   * respondent: respondents whose device is in dark mode get the built-in dark palette instead.
   * Older surveys stored `auto`, which used to mean "respondent" by default; it is read as light so that a
   * chosen design always looks the same in the studio, on the test link and live (ADR 0099).
   */
  colorScheme: z.preprocess((v) => (v === 'auto' ? 'light' : v), z.enum(['light', 'respondent'])).default('light'),
  font: z.enum(THEME_FONTS).default('system'),
  /** Corner radius of cards, answers and buttons, in pixels. */
  radius: z.number().int().min(0).max(28).default(12),
  density: z.enum(['comfortable', 'compact']).default('comfortable'),
  /** Page and answer animations. Always off for respondents who ask for reduced motion. */
  motion: z.enum(THEME_MOTION).default('subtle'),
  progress: z.enum(['bar', 'percent', 'none']).default('bar'),
  logo: logoDataUrl.optional(),
  logoAlt: z.string().max(120).optional(),
  /** Where the logo sits in the header. */
  logoPosition: z.enum(['left', 'center', 'right']).default('left'),
  nextLabel: z.string().max(40).optional(),
  backLabel: z.string().max(40).optional(),
  // ---- 2026-12 design library ----
  layout: z.enum(THEME_LAYOUTS).default('classic'),
  /** Second brand colour (gradients, highlights). */
  accent2: hexColor.optional(),
  backgroundStyle: z.enum(THEME_BACKGROUNDS).default('solid'),
  /** Second background colour for gradients and meshes. */
  background2: hexColor.optional(),
  backgroundImage: backgroundDataUrl.optional(),
  /** How the background picture fills the page (ADR 0068). */
  backgroundFit: z.enum(THEME_BACKGROUND_FITS).default('cover'),
  /**
   * Strength in percent of the page-colour wash laid over the background picture so questions stay readable
   * (0 = picture as it is). The old fixed wash was 55-75 %, which the default 65 keeps.
   */
  backgroundOverlay: z.number().int().min(0).max(90).default(65),
  cardStyle: z.enum(THEME_CARDS).default('outlined'),
  buttonShape: z.enum(['rounded', 'pill', 'square']).default('rounded'),
  /** How answer options look: outlined rows, filled when chosen, or large tiles. */
  optionStyle: z.enum(['outlined', 'filled', 'tiles']).default('outlined'),
  /** Decorative shapes behind the survey (CSS only, no files). */
  decoration: z.enum(THEME_DECORATIONS).default('none'),
  /** Page change animation (when motion is on). */
  transition: z.enum(THEME_TRANSITIONS).default('rise'),
  /** Width of the survey column. */
  width: z.enum(['narrow', 'standard', 'wide']).default('standard'),
  /** Text size of questions. */
  textSize: z.enum(['small', 'medium', 'large']).default('medium'),
  /** Short line shown above the questions (e.g. the brand or study name). */
  headerText: z.string().max(200).optional(),
  /** Small print under the survey (e.g. privacy note). Plain text, or HTML with links (ADR 0065). */
  footerText: z.string().max(SURVEY_FOOTER_MAX).optional(),
});
export type Theme = z.infer<typeof themeSchema>;

export const DEVICE_TYPES = ['desktop', 'tablet', 'mobile'] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];

export const deviceSettingsSchema = z.object({
  /** Devices allowed to take the survey. Others are screened out before a response is created. */
  allowed: z.array(z.enum(DEVICE_TYPES)).min(1).default(['desktop', 'tablet', 'mobile']),
  /** How grids appear on narrow screens: one card per row, or the full table with sideways scrolling. */
  gridOnMobile: z.enum(['cards', 'scroll']).default('cards'),
});
export type DeviceSettings = z.infer<typeof deviceSettingsSchema>;

/** A translated text. `source` is the source text it was translated from, to detect outdated entries. */
export const translationEntrySchema = z.object({
  text: z.string().max(10000),
  source: z.string().max(10000),
  /** machine: written by AI and not yet approved by a person. */
  status: z.enum(['machine', 'reviewed']),
});
export type TranslationEntry = z.infer<typeof translationEntrySchema>;

export const LANGUAGE_TAG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/;

export const languageSchema = z.object({
  tag: z.string().regex(LANGUAGE_TAG, 'Use a language tag such as fr, es-MX or zh-Hans'),
  name: z.string().min(1).max(60),
  /** Offered to respondents only when enabled (publishing then requires it to be complete and reviewed). */
  enabled: z.boolean().default(false),
  texts: z.record(z.string().max(200), translationEntrySchema).prefault({}),
});
export type Language = z.infer<typeof languageSchema>;

export const presentationSchema = z.object({
  theme: themeSchema.prefault({}),
  devices: deviceSettingsSchema.prefault({}),
  /** Name of the source language, shown in the respondent language menu. */
  sourceLanguageName: z.string().max(60).optional(),
  languages: z.array(languageSchema).max(60).default([]),
  /** Offer a "Read aloud" button that speaks the question with the device's own voices (no upload). */
  readAloud: z.boolean().default(false),
  /** Panel brand, audience and topic design (ADR 0102). Absent in older surveys: no panel, general topic. */
  experience: experienceSchema.prefault({}),
});
export type Presentation = z.infer<typeof presentationSchema>;
export type PresentationInput = z.input<typeof presentationSchema>;

export function parsePresentation(input: unknown): { ok: true; presentation: Presentation } | { ok: false; issues: SchemaIssue[] } {
  const result = presentationSchema.safeParse(input ?? {});
  if (result.success) return { ok: true, presentation: result.data };
  return { ok: false, issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) };
}

export function defaultPresentation(): Presentation {
  return presentationSchema.parse({});
}
export * from './templates.js';
export * from './designs.js';
export * from './format-guide.js';
export * from './page-templates.js';
export * from './catalog.js';

/** Languages written right to left (by primary subtag). */
const RTL_LANGUAGES = new Set(['ar', 'arc', 'ckb', 'dv', 'fa', 'he', 'iw', 'ks', 'ku', 'pa-arab', 'ps', 'sd', 'syr', 'ug', 'ur', 'yi']);

/** Writing direction of a BCP 47 language tag: `rtl` for Arabic, Hebrew, Persian, Urdu and the like. */
export function textDirection(tag: string | undefined): 'ltr' | 'rtl' {
  if (!tag) return 'ltr';
  const t = tag.toLowerCase();
  if (/-arab\b/.test(t) && !t.startsWith('en')) return 'rtl';
  if (/-(latn|cyrl)\b/.test(t)) return 'ltr';
  return RTL_LANGUAGES.has(t.split('-')[0]!) ? 'rtl' : 'ltr';
}

/** A number written the way the language writes it (digits, decimal and grouping marks). */
export function formatNumber(n: number, tag: string | undefined, maxFractionDigits = 2): string {
  try {
    return new Intl.NumberFormat(tag || 'en', { maximumFractionDigits: maxFractionDigits }).format(n);
  } catch {
    return String(n);
  }
}

/**
 * QA test case (blueprint phase 2): a set of answers and what must happen with them. Run against
 * every draft as a regression suite. `shows` and `skips` hold page or question ids; `outcome` is
 * `complete`, a termination status such as `terminate`, or `status:TERMINATION_ID`.
 */
export const qaTestCaseSchema = z.object({
  name: z.string().trim().min(1).max(200),
  answers: z.record(z.string().max(100), z.unknown()).default({}),
  /** Seed for randomized blocks, so the case always sees the same pages. */
  seed: z.string().max(100).default(''),
  expect: z
    .object({
      outcome: z.string().max(100).optional(),
      shows: z.array(z.string().max(100)).max(200).default([]),
      skips: z.array(z.string().max(100)).max(200).default([]),
      variables: z.record(z.string().max(100), z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}),
      /** Quotas the respondent must count toward (exactly this set when given). */
      quotas: z.array(z.string().max(100)).max(100).optional(),
    })
    .prefault({}),
});
export type QaTestCase = z.infer<typeof qaTestCaseSchema>;
export type QaTestCaseInput = z.input<typeof qaTestCaseSchema>;
export * from './survey-file.js';
export * from './compat.js';
export * from './ids.js';
export * from './contact.js';
export * from './invoice.js';
export * from './vendor-offer.js';
export * from './experience.js';
export * from './survey-emails.js';
