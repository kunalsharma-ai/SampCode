import ExcelJS from 'exceljs';
import type { Response, SurveyVersion } from '@zapx/db';
import {
  EYETRACK_STATUSES,
  allQuestions,
  parseEyeTrack,
  scaleCodes,
  type Answers,
  type ScaleQuestion,
  type SurveyDefinition,
} from '@zapx/survey-schema';
import { writeSav } from './sav';
import {
  EMPTY_CAMERA_SUMMARY,
  EXPRESSIONS,
  attentionPct,
  mergeCameraSummaries,
  readCameraSummary,
  type CameraSummary,
} from '@zapx/quality-core';
import { aoiDwellShares, codes, variables } from '@zapx/analysis-core';
import { computeVariables, prepareSurvey } from '@zapx/logic-engine';
import { TELEMETRY_COLUMNS } from '../interview/telemetry';

export interface Column {
  key: string;
  label: string;
  get(r: ExportRow): string | number | null;
  /** Value labels of a coded column (answer codes and their labels): the codebook, Excel labels sheet and SPSS. */
  values?: ValueLabel[];
  /** SPSS measurement level; coded columns default to nominal, others to scale. */
  measure?: 'nominal' | 'ordinal' | 'scale';
}

export interface ValueLabel {
  code: number;
  label: string;
}

const YES_NO: ValueLabel[] = [
  { code: 0, label: 'No' },
  { code: 1, label: 'Yes' },
];
const PICKED: ValueLabel[] = [
  { code: 0, label: 'Not selected' },
  { code: 1, label: 'Selected' },
];

export type ExportRow = Pick<
  Response,
  | 'id'
  | 'uid'
  | 'country'
  | 'language'
  | 'device'
  | 'status'
  | 'outcomeReason'
  | 'isTest'
  | 'startedAt'
  | 'completedAt'
  | 'answers'
  | 'mode'
  | 'durationMs'
  | 'qualityScore'
  | 'qualityFlags'
  | 'reviewState'
> & {
  /** Camera checks (ADR 0088), when the respondent agreed. */
  camera?: Response['camera'];
  vendor: { code: string } | null;
  interviewer?: { email: string; name?: string } | null;
  version: { version: number };
  /** Device telemetry at entry (ADR 0082). */
  telemetry?: unknown;
};

/** Prevent spreadsheet formula injection from respondent-typed text. */
export function safeCell(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

export function csvEscape(v: string | number | null): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'number' ? String(v) : safeCell(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The camera numbers of a response (ADR 0088): entry check and every page added up, or null without consent. */
function cameraTotals(r: ExportRow): { checks: string[]; total: CameraSummary } | null {
  const c = r.camera as { consent?: unknown; checks?: unknown; entry?: unknown; pages?: Record<string, unknown> } | null | undefined;
  if (!c || c.consent !== true) return null;
  const pages = Object.values(c.pages && typeof c.pages === 'object' ? c.pages : {})
    .map(readCameraSummary)
    .filter((s): s is CameraSummary => !!s);
  const total = pages.reduce((a, b) => mergeCameraSummaries(a, b), { ...EMPTY_CAMERA_SUMMARY, expr: { ...EMPTY_CAMERA_SUMMARY.expr } });
  return { checks: Array.isArray(c.checks) ? c.checks.map(String) : [], total };
}

export const hasCamera = (r: ExportRow) => cameraTotals(r) !== null;

/** Export columns of the camera checks: consent, attention while answering, one person, expression averages. */
export function cameraColumns(): Column[] {
  const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : null);
  const face = (r: ExportRow) => {
    const t = cameraTotals(r);
    return t?.checks.includes('faceCoding') ? t.total : null;
  };
  return [
    { key: 'camera_consent', label: 'Camera checks: respondent agreed (1 = yes)', get: (r) => (hasCamera(r) ? 1 : null), values: YES_NO },
    {
      key: 'eye_attention_pct',
      label: 'Eye tracking: share of time looking at the screen while answering (%)',
      get: (r) => {
        const t = cameraTotals(r);
        return t?.checks.includes('eyeTracking') ? attentionPct(t.total) : null;
      },
    },
    {
      key: 'face_one_person_pct',
      label: 'Face coding: share of time exactly one person was in view (%)',
      get: (r) => {
        const t = face(r);
        return t ? pct(t.oneFace, t.frames) : null;
      },
    },
    ...EXPRESSIONS.map((e): Column => ({
      key: `face_${e === 'browRaise' ? 'brow_raise' : e}`,
      label: `Face coding: average ${e === 'browRaise' ? 'raised brows' : e} (0-1)`,
      get: (r) => {
        const t = face(r);
        return t && t.oneFace ? t.expr[e] : null;
      },
    })),
  ];
}

export class ExportService {
  /** Columns are the union across every version answered, so data from all versions lines up. */
  columns(versions: Pick<SurveyVersion, 'definition'>[]): Column[] {
    const cols: Column[] = [
      { key: 'response_id', label: 'SampCode response id', get: (r) => r.id },
      { key: 'uid', label: 'Respondent id (UID)', get: (r) => r.uid },
      { key: 'vendor', label: 'Vendor code', get: (r) => r.vendor?.code ?? null },
      { key: 'country', label: 'Country', get: (r) => r.country },
      { key: 'language', label: 'Language', get: (r) => r.language },
      { key: 'device', label: 'Device', get: (r) => r.device },
      // ADR 0082: what the respondent's device reported at entry (system, browser, model, screen, time zone).
      ...TELEMETRY_COLUMNS.map((t): Column => ({
        key: t.column,
        label: `${t.label} (device telemetry)`,
        get: (r) => {
          const v = ((r.telemetry ?? {}) as Record<string, unknown>)[t.key];
          return typeof v === 'string' || typeof v === 'number' ? v : null;
        },
      })),
      { key: 'status', label: 'Status', get: (r) => r.status.toLowerCase() },
      { key: 'outcome_reason', label: 'Termination or quota that ended the interview', get: (r) => r.outcomeReason },
      { key: 'survey_version', label: 'Survey version answered', get: (r) => r.version.version },
      { key: 'test', label: 'Test response (1 = yes)', get: (r) => (r.isTest ? 1 : 0), values: YES_NO },
      { key: 'started_at', label: 'Started (UTC)', get: (r) => r.startedAt.toISOString() },
      { key: 'completed_at', label: 'Finished (UTC)', get: (r) => r.completedAt?.toISOString() ?? null },
      { key: 'mode', label: 'Mode (cawi = online, capi = face to face, cati = phone)', get: (r) => r.mode.toLowerCase() },
      { key: 'interviewer_name', label: 'Interviewer name (phone and CAPI)', get: (r) => r.interviewer?.name ?? null },
      { key: 'interviewer', label: 'Interviewer email (phone and CAPI)', get: (r) => r.interviewer?.email ?? null },
      {
        key: 'loi_seconds',
        label: 'Length of interview (seconds)',
        get: (r) => (r.durationMs === null ? null : Math.round(r.durationMs / 1000)),
      },
      { key: 'quality_score', label: 'Quality score (0-100)', get: (r) => r.qualityScore },
      {
        key: 'quality_flags',
        label: 'Quality flags',
        get: (r) => {
          const flags = Array.isArray(r.qualityFlags) ? (r.qualityFlags as Array<{ code: string; ref?: string }>) : [];
          return flags.length ? flags.map((f) => (f.ref ? `${f.code}:${f.ref}` : f.code)).join(' ') : null;
        },
      },
      { key: 'review', label: 'Quality review (none, pending, accepted, rejected)', get: (r) => r.reviewState.toLowerCase() },
    ];
    const seen = new Set(cols.map((c) => c.key));
    const add = (c: Column) => {
      if (!seen.has(c.key)) {
        seen.add(c.key);
        cols.push(c);
      }
    };
    const ans = (r: ExportRow) => (r.answers ?? {}) as Answers;
    for (const v of versions) {
      const def = prepareSurvey(v.definition as unknown as SurveyDefinition);
      for (const q of allQuestions(def)) {
        switch (q.type) {
          case 'info':
            break;
          case 'maxdiff':
          case 'conjoint': {
            // The design version and each pick; the design itself is downloadable from Analysis.
            const keys = [
              'v',
              ...(q.type === 'maxdiff'
                ? Array.from({ length: q.sets }, (_, i) => [`b${i + 1}`, `w${i + 1}`]).flat()
                : Array.from({ length: q.tasks }, (_, i) => `t${i + 1}`)),
            ];
            for (const k of keys)
              add({
                key: `${q.id}_${k}`,
                label: `${q.id}: ${k === 'v' ? 'design version' : k.startsWith('b') ? `best in set ${k.slice(1)}` : k.startsWith('w') ? `worst in set ${k.slice(1)}` : `choice in task ${k.slice(1)} (0 = none)`}`,
                get: (r) => {
                  const a = ans(r)[q.id];
                  return a && typeof a === 'object' && !Array.isArray(a) ? ((a as Record<string, number>)[k] ?? null) : null;
                },
              });
            break;
          }
          case 'signature':
            // The drawing stays in SampCode (shown in the review queue); the export says whether it was given.
            add({
              key: q.id,
              label: `${q.id}: signed (1/0)`,
              get: (r) => (ans(r)[q.id] === undefined ? null : ans(r)[q.id] ? 1 : 0),
              values: YES_NO,
            });
            break;
          case 'eyetrack': {
            // Experimental webcam eye tracking: the outcome, the calibration error, and per area of
            // interest the share of on-picture time spent in it. Raw gaze points stay in SampCode (Analysis).
            const read = (r: ExportRow) => parseEyeTrack(ans(r)[q.id]);
            add({
              key: `${q.id}_status`,
              label: `${q.id}: eye tracking (${EYETRACK_STATUSES.join(', ')})`,
              get: (r) => read(r)?.status ?? null,
            });
            add({
              key: `${q.id}_error_pct`,
              label: `${q.id}: calibration error (% of screen width)`,
              get: (r) => read(r)?.errorPct ?? null,
            });
            for (const aoi of q.aois)
              add({
                key: `${q.id}_aoi${aoi.code}_dwell_pct`,
                label: `${q.id}: ${aoi.label}, share of looking time (%)`,
                get: (r) => {
                  const a = read(r);
                  return a && a.status === 'recorded' ? aoiDwellShares([aoi], a)[0]! : null;
                },
              });
            break;
          }
          case 'hotspot':
            // Like multiple choice: one 0/1 column per area of the picture.
            for (const reg of q.regions)
              add({
                key: `${q.id}_${reg.code}`,
                label: `${q.id}: ${reg.label}`,
                values: PICKED,
                get: (r) => {
                  const a = ans(r)[q.id];
                  if (a === undefined || a === null) return null;
                  return Array.isArray(a) && a.includes(reg.code) ? 1 : 0;
                },
              });
            break;
          case 'cardsort':
            // One column per card: the code of the group it was sorted into.
            for (const o of q.options)
              add({
                key: `${q.id}_${o.code}`,
                label: `${q.id}: group of ${o.label}`,
                values: q.groups.map((g) => ({ code: g.code, label: g.label })),
                get: (r) => {
                  const a = ans(r)[q.id];
                  return a && typeof a === 'object' && !Array.isArray(a) ? ((a as Record<string, number>)[String(o.code)] ?? null) : null;
                },
              });
            break;
          case 'multi':
            for (const o of q.options)
              add({
                key: `${q.id}_${o.code}`,
                label: `${q.id}: ${o.label}`,
                values: PICKED,
                get: (r) => {
                  const a = ans(r)[q.id];
                  if (a === undefined || a === null) return null;
                  return Array.isArray(a) && a.includes(o.code) ? 1 : 0;
                },
              });
            break;
          case 'grid':
            if (q.multiple) {
              // Multiple answer grid: one 0/1 column per row and column, like multiple choice.
              for (const row of q.rows)
                for (const c of q.columns)
                  add({
                    key: `${q.id}_${row.id}_${c.code}`,
                    label: `${q.id}: ${row.label} - ${c.label}`,
                    values: PICKED,
                    get: (r) => {
                      const a = ans(r)[q.id];
                      if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
                      const cell = (a as Record<string, unknown>)[row.id];
                      return Array.isArray(cell) && cell.includes(c.code) ? 1 : 0;
                    },
                  });
              break;
            }
            for (const row of q.rows)
              add({
                key: `${q.id}_${row.id}`,
                label: `${q.id}: ${row.label}`,
                values: q.columns.map((c) => ({ code: c.code, label: c.label })),
                get: (r) => {
                  const a = ans(r)[q.id];
                  return a && typeof a === 'object' && !Array.isArray(a) ? ((a as Record<string, number>)[row.id] ?? null) : null;
                },
              });
            break;
          case 'ranking':
            // One column per item: its rank (1 = first), empty when not ranked.
            for (const o of q.options)
              add({
                key: `${q.id}_${o.code}`,
                label: `${q.id}: rank of ${o.label}`,
                measure: 'ordinal',
                get: (r) => {
                  const a = ans(r)[q.id];
                  if (!Array.isArray(a)) return null;
                  const i = a.indexOf(o.code);
                  return i < 0 ? null : i + 1;
                },
              });
            break;
          case 'sum':
            for (const o of q.options)
              add({
                key: `${q.id}_${o.code}`,
                label: `${q.id}: ${o.label}${q.unit ? ` (${q.unit})` : ''}`,
                get: (r) => {
                  const a = ans(r)[q.id];
                  return a && typeof a === 'object' && !Array.isArray(a) ? ((a as Record<string, number>)[String(o.code)] ?? null) : null;
                },
              });
            break;
          default:
            add({
              key: q.id,
              label: q.text,
              ...(q.type === 'single'
                ? { values: q.options.map((o) => ({ code: o.code, label: o.label })) }
                : q.type === 'scale'
                  ? { values: scaleLabels(q), measure: 'ordinal' as const }
                  : {}),
              get: (r) => {
                const a = ans(r)[q.id];
                return typeof a === 'number' || typeof a === 'string' ? a : null;
              },
            });
        }
      }
      // URL variables: stored with the answers when the respondent entered.
      for (const u of def.urlVariables ?? [])
        add({
          key: u.id,
          label: u.label ?? `${u.id} (link parameter ${u.param})`,
          get: (r) => {
            const a = ans(r)[u.id];
            return typeof a === 'number' || typeof a === 'string' ? a : null;
          },
        });
      // Calculated variables: worked out from each respondent's answers (formula of the first version that has it).
      for (const variable of def.variables ?? [])
        add({
          key: variable.id,
          label: variable.label ?? `${variable.id} = ${variable.expr}`,
          get: (r) => toCell(computeVariables(def, ans(r))[variable.id]),
        });
      // Recodes: group codes worked out from their source variable (multi-answer recodes as codes joined by ";").
      if ((def.recodes ?? []).length) {
        const vars = variables(def);
        for (const rc of def.recodes ?? []) {
          const v = vars.find((x) => x.id === rc.id && x.derivation?.kind === 'recode');
          if (!v) continue;
          const numericCodes = v.categories.filter((c): c is { code: number; label: string } => typeof c.code === 'number');
          add({
            key: rc.id,
            label: v.label,
            ...(v.kind !== 'multi' && numericCodes.length ? { values: numericCodes } : {}),
            get: (r) => {
              const a = ans(r);
              const c = codes(v, {
                answers: a,
                system: {
                  status: r.status.toLowerCase(),
                  mode: r.mode.toLowerCase(),
                  language: r.language,
                  device: r.device,
                  vendor: r.vendor?.code ?? null,
                },
                ...((def.variables ?? []).length ? { derived: computeVariables(def, a) } : {}),
              });
              return c.length ? (v.kind === 'multi' ? c.join(';') : (c[0] as number)) : null;
            },
          });
        }
      }
    }
    return cols;
  }

  toCsv(columns: Column[], rows: ExportRow[]): string {
    const lines = [columns.map((c) => csvEscape(c.key)).join(',')];
    for (const r of rows) lines.push(columns.map((c) => csvEscape(c.get(r))).join(','));
    return '﻿' + lines.join('\r\n') + '\r\n';
  }

  /**
   * Excel export (Kunal, 2026-12-17): three sheets. "Data (labels)" shows answer labels in place of
   * codes, "Data (codes)" the codes, and "Codebook" every variable with its description and codes.
   */
  async toXlsx(columns: Column[], rows: ExportRow[]): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Sampledge SampCode';
    const sheet = (name: string, cell: (c: Column, v: string | number | null) => string | number | null) => {
      const ws = wb.addWorksheet(name);
      ws.columns = columns.map((c) => ({ header: c.key, key: c.key, width: Math.min(40, Math.max(10, c.key.length + 2)) }));
      for (const r of rows) {
        ws.addRow(
          Object.fromEntries(
            columns.map((c) => {
              const v = cell(c, c.get(r));
              return [c.key, typeof v === 'string' ? safeCell(v) : v];
            }),
          ),
        );
      }
      ws.getRow(1).font = { bold: true };
      ws.views = [{ state: 'frozen', ySplit: 1 }];
    };
    sheet('Data (labels)', (c, v) => labelOf(c, v));
    sheet('Data (codes)', (_c, v) => v);

    const book = wb.addWorksheet('Codebook');
    book.columns = [
      { header: 'Variable', key: 'variable', width: 24 },
      { header: 'Description', key: 'description', width: 60 },
      { header: 'Code', key: 'code', width: 10 },
      { header: 'Label', key: 'label', width: 40 },
    ];
    for (const c of columns) {
      book.addRow({ variable: c.key, description: safeCell(c.label) });
      for (const v of c.values ?? []) book.addRow({ variable: c.key, code: v.code, label: safeCell(v.label) });
    }
    book.getRow(1).font = { bold: true };
    book.views = [{ state: 'frozen', ySplit: 1 }];
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  /** SPSS Statistics data file (.sav) with variable labels, value labels and measurement levels. */
  toSav(columns: Column[], rows: ExportRow[], title?: string): Buffer {
    return writeSav(
      columns.map((c) => ({ name: c.key, label: c.label, values: c.values, measure: c.measure })),
      rows.map((r) => columns.map((c) => c.get(r))),
      { label: title },
    );
  }
}

/** A cell with its answer label in place of the code (multi-answer recodes "1;3" become "A; C"). */
export function labelOf(c: Column, v: string | number | null): string | number | null {
  if (!c.values?.length || v === null) return v;
  const byCode = new Map(c.values.map((x) => [x.code, x.label]));
  if (typeof v === 'number') return byCode.get(v) ?? v;
  if (/^-?\d+(;-?\d+)*$/.test(v))
    return v
      .split(';')
      .map((x) => byCode.get(Number(x)) ?? x)
      .join('; ');
  return v;
}

/** Value labels of a rating scale: every point, with the end labels and "don't know". */
function scaleLabels(q: ScaleQuestion): ValueLabel[] {
  return scaleCodes(q).map((code) => ({
    code,
    label:
      q.dontKnow && code === q.dontKnow.code
        ? q.dontKnow.label
        : code === q.min && q.minLabel
          ? `${code} ${q.minLabel}`
          : code === q.max && q.maxLabel
            ? `${code} ${q.maxLabel}`
            : String(code),
  }));
}

/** A calculated variable's value as a spreadsheet cell (true/false become 1/0). */
function toCell(v: unknown): string | number | null {
  if (v === true) return 1;
  if (v === false) return 0;
  if (typeof v === 'number' || typeof v === 'string') return v;
  return null;
}
