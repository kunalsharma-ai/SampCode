/**
 * Checking a survey JSON text (JSON tab and Create survey's paste option): a bare survey definition, or a whole
 * SampCode survey file. Kept apart from the JSON tab's code editor so pages that only check JSON do not load
 * the editor (2026-12-31 performance work).
 */
import {
  parsePresentation,
  parseSurveyDefinition,
  SURVEY_FILE_FORMAT,
  fromJsonString,
  type Presentation,
  type SurveyDefinition,
} from '@zapx/survey-schema';
import { lineOfPath, parseJsonWithLines } from '@/lib/jsonLines';
import { friendlyPath } from '@/lib/ids';

export interface JsonProblem {
  /** Left out when the problem has no place in the text (e.g. the draft changed elsewhere). */
  line?: number;
  message: string;
  /** Where in the survey, in words ("Page 2 › question 1"). */
  where?: string;
}

export type JsonCheck = { ok: true; definition: SurveyDefinition; presentation?: Presentation } | { ok: false; problems: JsonProblem[] };

/** Check the JSON tab's text: a bare survey definition, or a whole SampCode survey file (definition + design). */
export function checkSurveyJson(text: string): JsonCheck {
  if (!text.trim()) return { ok: false, problems: [{ line: 1, message: 'The editor is empty. Paste a survey definition.' }] };
  let r = parseJsonWithLines(text);
  if (!r.ok)
    return { ok: false, problems: [{ line: r.error.line, message: `Not valid JSON (column ${r.error.column}): ${r.error.message}` }] };
  // The survey pasted as a JSON string ("{\"schemaVersion\":1,…}", Kunal 2026-12-31): read the JSON inside it.
  for (let i = 0; i < 3 && typeof r.value === 'string' && /^\s*[[{"]/.test(r.value); i++) {
    const inner = parseJsonWithLines(r.value);
    if (!inner.ok)
      return {
        ok: false,
        problems: [
          { line: 1, message: `The text inside the JSON string is not valid JSON (column ${inner.error.column}): ${inner.error.message}` },
        ],
      };
    r = inner;
  }
  const top = r.value as Record<string, unknown> | null;
  // In a survey file, the definition and design may be JSON strings too.
  const o: Record<string, unknown> | null =
    top && typeof top === 'object' && !Array.isArray(top)
      ? {
          ...top,
          ...('definition' in top ? { definition: fromJsonString(top.definition) } : {}),
          ...('presentation' in top ? { presentation: fromJsonString(top.presentation) } : {}),
        }
      : top;
  if (!o || typeof o !== 'object' || Array.isArray(o)) {
    return {
      ok: false,
      problems: [{ line: 1, message: 'The JSON must be one survey object: { "schemaVersion": 1, "title": …, "pages": [ … ] }' }],
    };
  }
  // A downloaded SampCode survey file holds the definition under "definition" (and the design under "presentation").
  const wrapped = o.format === SURVEY_FILE_FORMAT || (!('pages' in o) && typeof o.definition === 'object' && o.definition !== null);
  const prefix = wrapped ? 'definition' : '';
  const parsed = parseSurveyDefinition(wrapped ? o.definition : o);
  if (!parsed.ok) {
    return {
      ok: false,
      problems: parsed.issues.map((i) => ({
        line: lineOfPath(r.lines, [prefix, i.path].filter(Boolean).join('.')),
        message: i.message,
        where: i.path ? friendlyPath(i.path) : undefined,
      })),
    };
  }
  let presentation: Presentation | undefined;
  if (wrapped && o.presentation !== undefined) {
    const p = parsePresentation(o.presentation);
    if (!p.ok)
      return {
        ok: false,
        problems: [{ line: lineOfPath(r.lines, 'presentation'), message: 'The design settings ("presentation") are not valid.' }],
      };
    presentation = p.presentation;
  }
  return { ok: true, definition: parsed.definition, presentation };
}
