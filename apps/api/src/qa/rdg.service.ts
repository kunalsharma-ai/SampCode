import { randomInt } from 'node:crypto';
import { NotFoundException, UnprocessableEntityException } from '../http/errors';
import { simulateSurvey, type SimOutcome } from '@zapx/logic-engine';
import { parseSurveyDefinition } from '@zapx/survey-schema';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { type SurveysService } from '../surveys/surveys.service';
import { type ExportRow, type ExportService } from '../exports/export.service';

export interface RdgInput {
  respondents: number;
  seed?: string;
  target: 'draft' | 'live';
  format: 'csv' | 'xlsx' | 'sav';
  /** Keep only interviews that ended as complete. */
  completesOnly: boolean;
}

const STATUS: Record<SimOutcome, ExportRow['status']> = {
  complete: 'COMPLETE',
  terminate: 'TERMINATE',
  quality_fail: 'QUALITY_FAIL',
  quota_full: 'QUOTA_FULL',
  stuck: 'PARTIAL',
  error: 'TECHNICAL_ERROR',
};
const DEVICES = ['desktop', 'mobile', 'tablet'] as const;

/**
 * RDG (random data generator): random respondents run through the survey's real logic (skips,
 * terminations, quotas, validation, calculated variables) and written out in the same layout as the
 * data export, so a team can check the logic in the data before fieldwork. Nothing is stored: no
 * responses are created and quotas are not touched. Rows are marked as test data (test = 1, ids RDG-…).
 */
export class RdgService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly surveys: SurveysService,
    private readonly exports: ExportService,
    private readonly audit: AuditService,
  ) {}

  async generate(user: AuthUser, surveyId: string, input: RdgInput) {
    const survey = await this.surveys.getSurvey(user, surveyId);
    let version;
    if (input.target === 'live') {
      if (!survey.liveVersionId) throw new NotFoundException('This survey has no published version yet');
      version = await this.prisma.surveyVersion.findUniqueOrThrow({ where: { id: survey.liveVersionId } });
    } else {
      version = await this.surveys.draft(user, surveyId);
    }
    const parsed = parseSurveyDefinition(version.definition);
    if (!parsed.ok) throw new UnprocessableEntityException({ message: 'The survey definition is not valid', issues: parsed.issues });
    const seed = input.seed ?? String(randomInt(1, 2 ** 31));

    const rows: ExportRow[] = [];
    const now = Date.now();
    const report = simulateSurvey(parsed.definition, {
      respondents: input.respondents,
      seed,
      onInterview: (iv) => {
        if (input.completesOnly && iv.outcome !== 'complete') return;
        const id = `RDG-${String(iv.index + 1).padStart(5, '0')}`;
        // Spread start times over the last day and lengths over 3-15 minutes, deterministic per row.
        const durationMs = (180 + ((iv.index * 7919) % 720)) * 1000;
        const startedAt = new Date(now - ((iv.index * 104729) % 86_400_000) - durationMs);
        rows.push({
          id,
          uid: id,
          country: null,
          language: parsed.definition.language,
          device: DEVICES[iv.index % DEVICES.length]!,
          status: STATUS[iv.outcome],
          outcomeReason: iv.reason ?? null,
          isTest: true,
          startedAt,
          completedAt: iv.outcome === 'stuck' ? null : new Date(startedAt.getTime() + durationMs),
          answers: iv.answers as ExportRow['answers'],
          mode: 'CAWI',
          durationMs: iv.outcome === 'stuck' ? null : durationMs,
          qualityScore: null,
          qualityFlags: [],
          reviewState: 'NONE',
          vendor: null,
          version: { version: version.version },
        });
      },
    });

    const versions = [{ definition: version.definition, version: version.version }];
    const columns = this.exports.columns(versions);
    await this.audit.record(user, 'survey.rdg', 'survey', surveyId, {
      version: version.version,
      respondents: report.respondents,
      rows: rows.length,
      seed: report.seed,
      format: input.format,
    });
    const base = `${(survey.name || 'survey').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60) || 'survey'}_RDG_${rows.length}`;
    const summary = { respondents: report.respondents, rows: rows.length, seed: report.seed, outcomes: report.outcomes };
    if (input.format === 'xlsx')
      return {
        name: `${base}.xlsx`,
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        data: await this.exports.toXlsx(columns, rows),
        summary,
      };
    if (input.format === 'sav')
      return { name: `${base}.sav`, type: 'application/x-spss-sav', data: this.exports.toSav(columns, rows, survey.name), summary };
    return { name: `${base}.csv`, type: 'text/csv; charset=utf-8', data: Buffer.from(this.exports.toCsv(columns, rows)), summary };
  }
}
