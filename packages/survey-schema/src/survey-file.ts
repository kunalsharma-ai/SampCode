/**
 * SampCode survey files (2026-12 revamp): a survey's questions, logic and design in one JSON file,
 * for moving a survey between workspaces. Reading a file only parses JSON data; nothing in it runs.
 */
import { parsePresentation, parseSurveyDefinition, type Presentation, type SurveyDefinition } from './index.js';

export const SURVEY_FILE_FORMAT = 'sampcode-survey';
/** Largest survey file accepted, in bytes. */
export const SURVEY_FILE_MAX_BYTES = 5_000_000;

export type SurveyFileResult =
  | {
      ok: true;
      name: string;
      definition: SurveyDefinition;
      presentation?: Presentation;
      /** What was rewritten from another tool's JSON. */ notes: string[];
    }
  | { ok: false; error: string };

/**
 * Survey JSON sent as a JSON string (Kunal 2026-12-31): APIs, databases and spreadsheets often hand over the survey
 * as text, e.g. "{\"schemaVersion\":1,…}". Such a string is read as the JSON inside it (nested up to three times).
 * Anything else is returned unchanged.
 */
export function fromJsonString(value: unknown): unknown {
  let v = value;
  for (let i = 0; i < 3 && typeof v === 'string'; i++) {
    const t = v.trim();
    if (!(t.startsWith('{') || t.startsWith('[') || t.startsWith('"'))) break;
    try {
      v = JSON.parse(t);
    } catch {
      break;
    }
  }
  return v;
}

/** Read a SampCode survey file, or a bare survey definition (the JSON tab's content). */
export function readSurveyFile(text: string): SurveyFileResult {
  if (text.length > SURVEY_FILE_MAX_BYTES) return { ok: false, error: 'The file is larger than 5 MB.' };
  let data: unknown;
  try {
    data = fromJsonString(JSON.parse(text));
  } catch {
    return { ok: false, error: 'This is not a JSON file.' };
  }
  if (!data || typeof data !== 'object') return { ok: false, error: 'This file does not contain a survey.' };
  const raw = data as Record<string, unknown>;
  // The definition and design may also come as JSON strings inside the file.
  const o: Record<string, unknown> = { ...raw, definition: fromJsonString(raw.definition), presentation: fromJsonString(raw.presentation) };
  const wrapped = o.format === SURVEY_FILE_FORMAT;
  if (!wrapped && !Array.isArray(o.pages)) return { ok: false, error: 'This file does not contain a SampCode survey.' };
  const def = parseSurveyDefinition(wrapped ? o.definition : o);
  if (!def.ok) {
    const i = def.issues[0];
    return { ok: false, error: `The survey in this file is not valid${i ? `: ${i.path} ${i.message}` : ''}.` };
  }
  let presentation: Presentation | undefined;
  if (wrapped && o.presentation !== undefined) {
    const p = parsePresentation(o.presentation);
    if (!p.ok) return { ok: false, error: 'The design settings in this file are not valid.' };
    presentation = p.presentation;
  }
  const name = (wrapped && typeof o.name === 'string' && o.name.trim()) || def.definition.title || 'Imported survey';
  return { ok: true, name: name.slice(0, 200), definition: def.definition, presentation, notes: def.notes };
}
