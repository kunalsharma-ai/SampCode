/**
 * Interviewer mobile app (ADR 0082). An interviewer signs in to the SampCode app on their phone and
 * sees the surveys an administrator or programmer assigned to them. Before each interview the app
 * offers to record the voice of the interview; the survey then runs exactly as the online survey
 * does, inside the app on the same phone, while the app records with the microphone. The response is
 * kept as a face-to-face (CAPI) interview by that interviewer, and the recording is stored with it.
 *
 * Routes live under /api/capi/mobile, so the "capi" feature of the subscription gates them.
 */
import { randomBytes } from 'node:crypto';
import type { Router } from 'express';
import { z } from 'zod';
import { DEFAULT_RECORDING_CONSENT, capiSettingsOf } from '@zapx/survey-schema';
import { classifyDevice } from '@zapx/logic-engine';
import { ConflictException, ForbiddenException, NotFoundException, BadRequestException } from '../http/errors';
import type { RouteKit } from '../http/routes';
import type { AuthUser } from '../auth/auth.types';
import { parseBody } from '../common/validation';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { config } from '../config';
import { type InterviewService } from '../interview/interview.service';
import { buildTelemetry, telemetryHintsSchema } from '../interview/telemetry';
import { AUDIO_REF, type CaptureService } from '../captures/capture.service';
import type { UploadedFile } from '../imports/documents';

const startSchema = z.object({
  /** Record the voice of the interview with the phone's microphone (the respondent agreed). */
  record: z.boolean(),
  /** Optional name or id the interviewer types for the respondent. */
  respondent: z.string().trim().max(120).optional(),
  /** The phone: system, model, screen and app version, reported by the app. */
  device: telemetryHintsSchema
    .extend({
      screen: z.string().max(20).optional(),
      languages: z.string().max(100).optional(),
      timeZone: z.string().max(64).optional(),
      tablet: z.boolean().optional(),
    })
    .optional(),
});

/** Respondent ids made here start with M- so they never collide with link or panel ids. */
const newUid = () => `M-${randomBytes(9).toString('base64url')}`;

export class MobileInterviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly interviews: InterviewService,
    private readonly captures: CaptureService,
  ) {}

  private async assigned(user: AuthUser, surveyId: string) {
    const a = await this.prisma.capiAssignment.findUnique({
      where: { surveyId_interviewerId: { surveyId, interviewerId: user.id } },
      include: { survey: true },
    });
    if (!a || !a.active || a.tenantId !== user.tenantId || a.survey.deletedAt) throw new NotFoundException('Survey not found');
    return a;
  }

  /** The interviewer's dashboard: every survey assigned to them, live ones first. */
  async surveys(user: AuthUser) {
    const list = await this.prisma.capiAssignment.findMany({
      where: { interviewerId: user.id, tenantId: user.tenantId, active: true, survey: { deletedAt: null, archivedAt: null } },
      include: { survey: { include: { project: { select: { name: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
    const ids = list.map((a) => a.surveyId);
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const [mine, today] = await Promise.all([
      this.prisma.response.groupBy({
        by: ['surveyId', 'status'],
        where: { interviewerId: user.id, surveyId: { in: ids }, isTest: false },
        _count: true,
      }),
      this.prisma.response.groupBy({
        by: ['surveyId'],
        where: { interviewerId: user.id, surveyId: { in: ids }, startedAt: { gte: dayStart } },
        _count: true,
      }),
    ]);
    const versions = await this.prisma.surveyVersion.findMany({
      where: { id: { in: list.map((a) => a.survey.liveVersionId).filter((v): v is string => !!v) } },
      select: { id: true, definition: true },
    });
    const rows = list.map((a) => {
      const s = a.survey;
      const def = versions.find((v) => v.id === s.liveVersionId)?.definition as { settings?: { capi?: unknown } } | undefined;
      const capi = capiSettingsOf(def ?? {});
      const count = (status?: string) =>
        mine.filter((m) => m.surveyId === s.id && (!status || m.status === status)).reduce((n, m) => n + m._count, 0);
      return {
        id: s.id,
        name: s.name,
        projectName: s.project.name,
        status: s.status,
        live: s.status === 'LIVE' && !!s.liveVersionId,
        /** How the survey was launched: phone surveys also show under Phone surveys. */
        launch: s.phoneAppAt ? ('phone' as const) : ('online' as const),
        target: a.target,
        completes: count('COMPLETE'),
        interviews: count(),
        today: today.find((t) => t.surveyId === s.id)?._count ?? 0,
        consentText: capi.consentText?.trim() || DEFAULT_RECORDING_CONSENT,
      };
    });
    return rows.sort((x, y) => Number(y.live) - Number(x.live));
  }

  /** Start an interview on the interviewer's phone: answers the survey address the app opens. */
  async start(user: AuthUser, surveyId: string, body: unknown, userAgent?: string) {
    const input = parseBody(startSchema, body);
    const a = await this.assigned(user, surveyId);
    if (a.survey.status !== 'LIVE' || !a.survey.liveVersionId) throw new ConflictException('This survey is not live. It may be on hold.');
    const d = input.device ?? {};
    const device = d.tablet ? 'tablet' : classifyDevice(userAgent, { touch: true, screenShortSide: shortSide(d.screen) });
    const telemetry = buildTelemetry(
      userAgent,
      device,
      {
        ...(d.screen ? { screen: d.screen } : {}),
        ...(d.languages ? { langs: d.languages } : {}),
        ...(d.timeZone ? { tz: d.timeZone } : {}),
      },
      d,
    );
    const uid = newUid();
    const started = await this.interviews.startCati({
      surveyId,
      uid,
      interviewerId: user.id,
      mode: 'CAPI',
      entryParams: { mode: 'capi', ...(input.respondent ? { respondent: input.respondent } : {}) },
      telemetry,
      audio: input.record ? 'recorded' : 'declined',
    });
    await this.audit.record(user, 'capi.mobile_interview_start', 'survey', surveyId, {
      responseId: started.responseId,
      record: input.record,
    });
    return {
      responseId: started.responseId,
      uid,
      record: input.record,
      runtimeUrl: `${config().RUNTIME_BASE_URL.replace(/\/$/, '')}/r/${started.token}`,
    };
  }

  /** The interviewer's own interviews on a survey, newest first. */
  async mine(user: AuthUser, surveyId: string) {
    await this.assigned(user, surveyId);
    const list = await this.prisma.response.findMany({
      where: { surveyId, interviewerId: user.id },
      orderBy: { startedAt: 'desc' },
      take: 50,
      select: {
        id: true,
        uid: true,
        status: true,
        startedAt: true,
        completedAt: true,
        durationMs: true,
        entryParams: true,
        location: true,
        captures: { where: { kind: 'audio', deletedAt: null }, select: { id: true } },
      },
    });
    return list.map((r) => ({
      id: r.id,
      uid: r.uid,
      respondent: ((r.entryParams ?? {}) as Record<string, string>).respondent ?? null,
      status: r.status,
      startedAt: r.startedAt,
      completedAt: r.completedAt,
      durationMs: r.durationMs,
      recording: r.captures.length ? 'saved' : ((r.location ?? {}) as { audio?: string }).audio === 'recorded' ? 'missing' : 'off',
    }));
  }

  /** The voice recording of an interview, uploaded when the interviewer finishes. Idempotent. */
  async recording(user: AuthUser, responseId: string, file?: UploadedFile) {
    if (!file) throw new BadRequestException('Attach the recording');
    const r = await this.prisma.response.findUnique({
      where: { id: responseId },
      select: { id: true, tenantId: true, surveyId: true, interviewerId: true, mode: true },
    });
    if (!r || r.tenantId !== user.tenantId) throw new NotFoundException('Interview not found');
    if (r.interviewerId !== user.id || r.mode !== 'CAPI') throw new ForbiddenException('This interview belongs to another interviewer.');
    const c = await this.captures.saveInterviewRecording(
      { tenantId: r.tenantId, surveyId: r.surveyId, responseId: r.id, ref: AUDIO_REF, uploadedById: user.id },
      file.buffer,
    );
    await this.prisma.response.update({ where: { id: r.id }, data: { location: { audio: 'recorded' } } });
    await this.audit.record(user, 'capi.mobile_recording', 'response', r.id, { captureId: c.id, size: c.size });
    return { id: c.id, size: c.size };
  }
}

function shortSide(screen: string | undefined): number | undefined {
  const [w, h] = (screen ?? '').split('x').map(Number);
  return w && h ? Math.min(w, h) : undefined;
}

const ROLES = ['INTERVIEWER'] as const;

/** Express routes of the interviewer mobile app (mounted by src/http/app.ts). */
export function mobileInterviewRoutes(r: Router, svc: MobileInterviewService, kit: RouteKit) {
  const name = 'MobileInterviewController';
  r.get(
    '/api/capi/mobile/surveys',
    ...kit.route({ controller: name, handler: 'surveys', method: 'get', roles: [...ROLES] }, (req) => svc.surveys(req.user as AuthUser)),
  );
  r.post(
    '/api/capi/mobile/surveys/:id/interviews',
    ...kit.route(
      { controller: name, handler: 'start', method: 'post', status: 200, roles: [...ROLES], throttle: { limit: 60, ttl: 60_000 } },
      (req) => svc.start(req.user as AuthUser, req.params.id, req.body, req.headers['user-agent'] as string | undefined),
    ),
  );
  r.get(
    '/api/capi/mobile/surveys/:id/interviews',
    ...kit.route({ controller: name, handler: 'mine', method: 'get', roles: [...ROLES] }, (req) =>
      svc.mine(req.user as AuthUser, req.params.id),
    ),
  );
  r.post(
    '/api/capi/mobile/interviews/:id/recording',
    ...kit.route(
      {
        controller: name,
        handler: 'recording',
        method: 'post',
        status: 200,
        roles: [...ROLES],
        throttle: { limit: 60, ttl: 60_000 },
        upload: { field: 'file', limits: { fileSize: config().CAPTURE_MAX_MB * 1024 * 1024, files: 1, fields: 2 } },
      },
      (req) => svc.recording(req.user as AuthUser, req.params.id, req.file as unknown as UploadedFile),
    ),
  );
}
