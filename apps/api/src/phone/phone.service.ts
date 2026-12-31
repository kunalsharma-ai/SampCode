import { randomBytes } from 'node:crypto';
import { hash } from 'bcryptjs';
import { ConflictException, ForbiddenException, NotFoundException } from '../http/errors';
import type { CatiCase, Survey } from '@zapx/db';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { type AccessService } from '../common/access.service';
import { type SecretBox } from '../platform/secret-box';
import { type CatiService, CASE_LEASE_MS, PHONE_APP, normalizePhone } from '../cati/cati.service';
import { type TelephonyService } from '../cati/telephony.service';
import { phoneHash } from '../cati/calling-rules';
import { integration } from '../platform/integrations';
import type { AuthUser } from '../auth/auth.types';
import { type PlanService } from '../plans/plan.service';
import { assertNotArchived } from '../surveys/archived';

/** Statuses of a phone-app call, in the words the studio and the app show. */
export type PhoneCallState = 'in_call' | 'interviewed' | 'callback' | 'retry' | 'closed';

function stateOf(c: Pick<CatiCase, 'status' | 'lockedUntil'>): PhoneCallState {
  if (c.status === 'DONE') return 'interviewed';
  if (c.status === 'CALLBACK') return 'callback';
  if (c.status === 'CLOSED') return 'closed';
  if (c.status === 'IN_CALL' && c.lockedUntil && c.lockedUntil > new Date()) return 'in_call';
  return 'retry';
}

/**
 * The phone app (ADR 0059). A published survey is added to the phone app from Fieldwork > Calls
 * (after a confirmation). Interviewers then start calls in the Android app by typing the respondent's
 * details: each call is a CATI case of source "phone_app", so dialling, the interview, outcomes and
 * call recording reuse the CATI and dialer code. Recordings are made by the dialer (Twilio) on the
 * server, because Android gives ordinary apps silence from the microphone during a phone call.
 */
export class PhoneService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
    private readonly secrets: SecretBox,
    private readonly cati: CatiService,
    private readonly telephony: TelephonyService,
    private readonly plans: PlanService,
  ) {}

  private async survey(user: AuthUser, surveyId: string): Promise<Survey> {
    const s = await this.prisma.survey.findFirst({ where: { id: surveyId, deletedAt: null, ...this.access.surveys(user) } });
    if (!s || s.tenantId !== user.tenantId) throw new NotFoundException('Survey not found');
    assertNotArchived(s);
    return s;
  }

  /** A phone-app survey the member may call: interviewers need an active assignment. */
  private async callable(user: AuthUser, surveyId: string) {
    const s = await this.survey(user, surveyId);
    if (!s.phoneAppAt) throw new NotFoundException('This survey is not in the phone app');
    if (user.role === 'INTERVIEWER') {
      const a = await this.prisma.capiAssignment.findUnique({ where: { surveyId_interviewerId: { surveyId, interviewerId: user.id } } });
      if (!a?.active) throw new NotFoundException('Survey not found');
    }
    return s;
  }

  private async recording(surveyId: string) {
    const d = await this.prisma.catiDialer.findUnique({ where: { surveyId } });
    const available = integration('twilio').enabled;
    return {
      /** Calls on this survey are recorded (needs the dialer: Twilio in Settings > Integrations). */
      recordCalls: available && !!d?.enabled && !!d.recordCalls,
      /** The option as saved, even while the dialer is unavailable. */
      recordCallsSaved: !!d?.recordCalls,
      recordingNotice: d?.recordingNotice ?? null,
      dialerAvailable: available,
    };
  }

  // ---- Studio: add a survey, its settings, the overview ---------------------------------------------

  /** The phone-app state of one survey (Share & manage, the published panel, the confirmation pop-up). */
  async state(user: AuthUser, surveyId: string) {
    const s = await this.survey(user, surveyId);
    return {
      surveyId: s.id,
      name: s.name,
      status: s.status,
      published: !!s.liveVersionId,
      inPhoneApp: !!s.phoneAppAt,
      addedAt: s.phoneAppAt,
      ...(await this.recording(s.id)),
    };
  }

  /**
   * Add the survey to the phone app (or take it out) and set call recording. Recording turns the
   * dialer on for the survey (numbers are then hidden from interviewers and calls go through Twilio).
   */
  async set(user: AuthUser, surveyId: string, input: { enabled?: boolean; recordCalls?: boolean; recordingNotice?: string | null }) {
    const s = await this.survey(user, surveyId);
    if (input.enabled === true && !s.liveVersionId) throw new ConflictException('Publish the survey first, then add it to the phone app.');
    if (input.recordCalls !== undefined || input.recordingNotice !== undefined) {
      const d = await this.prisma.catiDialer.findUnique({ where: { surveyId } });
      const recordCalls = input.recordCalls ?? !!d?.recordCalls;
      if (recordCalls && !integration('twilio').enabled)
        throw new ConflictException(
          'Call recording needs the SampCode dialer. Turn on Twilio in Settings > Integrations first: Android does not let apps record ordinary phone calls.',
        );
      await this.telephony.setDialer(user, surveyId, {
        enabled: recordCalls ? true : !!d?.enabled,
        recordCalls,
        recordingNotice: (input.recordingNotice === undefined ? d?.recordingNotice : input.recordingNotice) ?? undefined,
      });
    }
    if (input.enabled !== undefined && input.enabled !== !!s.phoneAppAt) {
      await this.prisma.survey.update({
        where: { id: s.id },
        data: input.enabled ? { phoneAppAt: new Date(), phoneAppById: user.id } : { phoneAppAt: null, phoneAppById: null },
      });
      await this.audit.record(user, input.enabled ? 'phone.survey_add' : 'phone.survey_remove', 'survey', s.id, {});
    }
    return this.state(user, surveyId);
  }

  // ---- Interviewers of a phone survey (Kunal 2026-12-26) -------------------------------------------

  /**
   * The organization's interviewers (team members with the interviewer role), each marked when assigned
   * to this survey. Shown on the launch pop-up when "Phone survey" is chosen, on the phone card of the
   * published panel and in Fieldwork > Calls. Assignments are the same ones the CAPI app uses.
   */
  async interviewers(user: AuthUser, surveyId: string) {
    const s = await this.survey(user, surveyId);
    const [people, assigned] = await Promise.all([
      this.prisma.user.findMany({
        where: { tenantId: user.tenantId, role: 'INTERVIEWER', disabledAt: null },
        select: { id: true, name: true, email: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.capiAssignment.findMany({ where: { surveyId: s.id, active: true }, select: { interviewerId: true } }),
    ]);
    const on = new Set(assigned.map((a) => a.interviewerId));
    return {
      interviewers: people.map((p) => ({ ...p, assigned: on.has(p.id) })),
      /** Only administrators add new members (an interviewer is a sign-in to the Android app). */
      canAddInterviewers: user.role === 'ADMIN',
    };
  }

  /** Make exactly these interviewers the survey's assigned interviewers (others are ended, not deleted). */
  async setInterviewers(user: AuthUser, surveyId: string, interviewerIds: string[]) {
    const s = await this.survey(user, surveyId);
    const ids = [...new Set(interviewerIds)];
    const people = await this.prisma.user.findMany({
      where: { id: { in: ids }, tenantId: user.tenantId, role: 'INTERVIEWER', disabledAt: null },
      select: { id: true, email: true },
    });
    if (people.length !== ids.length) throw new NotFoundException('Interviewer not found');
    const current = await this.prisma.capiAssignment.findMany({ where: { surveyId: s.id, active: true }, select: { interviewerId: true } });
    const added = people.filter((p) => !current.some((c) => c.interviewerId === p.id));
    const ended = current.filter((c) => !ids.includes(c.interviewerId)).map((c) => c.interviewerId);
    for (const p of added)
      await this.prisma.capiAssignment.upsert({
        where: { surveyId_interviewerId: { surveyId: s.id, interviewerId: p.id } },
        create: { tenantId: user.tenantId, surveyId: s.id, interviewerId: p.id },
        update: { active: true },
      });
    if (ended.length)
      await this.prisma.capiAssignment.updateMany({ where: { surveyId: s.id, interviewerId: { in: ended } }, data: { active: false } });
    if (added.length || ended.length)
      await this.audit.record(user, 'phone.interviewers_set', 'survey', s.id, { added: added.map((p) => p.email), ended: ended.length });
    return this.interviewers(user, surveyId);
  }

  /**
   * Add a new team member with the interviewer role (administrators only) and, unless told not to,
   * assign them to the survey. The launch pop-up passes assign: false and assigns on publish.
   */
  async addInterviewer(user: AuthUser, surveyId: string, input: { name: string; email: string; password: string; assign: boolean }) {
    const s = await this.survey(user, surveyId);
    if (user.role !== 'ADMIN') throw new ForbiddenException('Only administrators can add team members. Ask an administrator.');
    if (await this.prisma.user.findUnique({ where: { email: input.email } }))
      throw new ConflictException('An account with this email already exists');
    await this.plans.assertSeat(user.tenantId, 'INTERVIEWER');
    const created = await this.prisma.user.create({
      data: {
        tenantId: user.tenantId,
        email: input.email,
        name: input.name,
        role: 'INTERVIEWER',
        projectScope: 'ALL',
        passwordHash: await hash(input.password, 10),
      },
      select: { id: true, name: true, email: true },
    });
    await this.audit.record(user, 'user.create', 'user', created.id, { email: created.email, role: 'INTERVIEWER', from: 'phone survey' });
    if (input.assign) {
      await this.prisma.capiAssignment.create({ data: { tenantId: user.tenantId, surveyId: s.id, interviewerId: created.id } });
      await this.audit.record(user, 'phone.interviewers_set', 'survey', s.id, { added: [created.email], ended: 0 });
    }
    return { interviewer: { ...created, assigned: input.assign }, ...(await this.interviewers(user, surveyId)) };
  }

  /** Fieldwork > Calls: every phone-app survey with its status, calls, interviews and recordings. */
  async overview(user: AuthUser) {
    const surveys = await this.prisma.survey.findMany({
      where: { ...this.access.surveys(user), tenantId: user.tenantId, deletedAt: null, archivedAt: null, phoneAppAt: { not: null } },
      orderBy: { phoneAppAt: 'desc' },
      take: 200,
    });
    return Promise.all(
      surveys.map(async (s) => {
        const [byStatus, last, recordings, assigned] = await Promise.all([
          this.prisma.catiCase.groupBy({ by: ['status'], where: { surveyId: s.id, source: PHONE_APP }, _count: true }),
          this.prisma.catiCase.findFirst({ where: { surveyId: s.id, source: PHONE_APP }, orderBy: { updatedAt: 'desc' } }),
          this.phoneDials(s.id, { recordingStatus: 'stored' }).then((r) => r.length),
          this.prisma.capiAssignment.findMany({
            where: { surveyId: s.id, active: true },
            select: { interviewer: { select: { name: true } } },
            orderBy: { createdAt: 'asc' },
          }),
        ]);
        const count = (st: string) => byStatus.find((r) => r.status === st)?._count ?? 0;
        return {
          id: s.id,
          name: s.name,
          status: s.status,
          addedAt: s.phoneAppAt,
          calls: byStatus.reduce((n, r) => n + r._count, 0),
          interviewed: count('DONE'),
          callbacks: count('CALLBACK'),
          recordings,
          interviewers: assigned.map((a) => a.interviewer.name),
          lastCallAt: last?.updatedAt ?? null,
          ...(await this.recording(s.id)),
        };
      }),
    );
  }

  /** Dialer calls placed for phone-app cases of a survey. */
  private async phoneDials(surveyId: string, where: { recordingStatus?: string } = {}) {
    const ids = (await this.prisma.catiCase.findMany({ where: { surveyId, source: PHONE_APP }, select: { id: true } })).map((c) => c.id);
    return ids.length ? this.prisma.catiDial.findMany({ where: { surveyId, caseId: { in: ids }, ...where } }) : [];
  }

  /** Fieldwork > Calls: the calls of one phone-app survey, with outcome, interview and recording. */
  async calls(user: AuthUser, surveyId: string) {
    const s = await this.survey(user, surveyId);
    const cases = await this.prisma.forTenant(user.tenantId).catiCase.findMany({
      where: { surveyId: s.id, tenantId: user.tenantId, source: PHONE_APP },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return this.present(user.tenantId, cases);
  }

  private async present(tenantId: string, cases: CatiCase[]) {
    const ids = cases.map((c) => c.id);
    const [dials, responses, people] = await Promise.all([
      ids.length ? this.prisma.catiDial.findMany({ where: { tenantId, caseId: { in: ids } }, orderBy: { createdAt: 'desc' } }) : [],
      this.prisma.response.findMany({
        where: { tenantId, id: { in: cases.map((c) => c.responseId).filter((x): x is string => !!x) } },
        select: { id: true, uid: true, status: true, completedAt: true },
      }),
      this.prisma.user.findMany({
        where: { tenantId, id: { in: [...new Set(cases.map((c) => c.createdById).filter((x): x is string => !!x))] } },
        select: { id: true, name: true },
      }),
    ]);
    return cases.map((c) => {
      const mine = dials.filter((d) => d.caseId === c.id);
      const stored = mine.find((d) => d.recordingStatus === 'stored' && d.captureId);
      const recorded = stored ?? mine.find((d) => d.record);
      return {
        id: c.id,
        code: c.code,
        name: c.name,
        phoneHint: c.phoneHint ? `…${c.phoneHint}` : 'erased',
        note: (c.data as Record<string, string>)?.note ?? null,
        interviewer: people.find((p) => p.id === c.createdById)?.name ?? null,
        state: stateOf(c),
        lastDisposition: c.lastDisposition,
        attempts: c.attempts,
        nextCallAt: c.status === 'CALLBACK' ? c.nextCallAt : null,
        startedAt: c.createdAt,
        updatedAt: c.updatedAt,
        response: responses.find((r) => r.id === c.responseId) ?? null,
        talkSeconds: mine.reduce((n, d) => n + (d.talkSeconds ?? 0), 0) || null,
        recording: recorded
          ? {
              status: recorded.recordingStatus,
              url: stored ? `/api/captures/${stored.captureId}` : null,
              talkSeconds: recorded.talkSeconds,
            }
          : null,
      };
    });
  }

  // ---- The app: surveys, starting a call, my calls -------------------------------------------------

  /** Surveys the member can call from the phone app. */
  async mySurveys(user: AuthUser) {
    const surveys =
      user.role === 'INTERVIEWER'
        ? (
            await this.prisma.capiAssignment.findMany({
              where: { interviewerId: user.id, active: true, survey: { deletedAt: null, archivedAt: null, phoneAppAt: { not: null } } },
              include: { survey: true },
            })
          ).map((a) => a.survey)
        : await this.prisma.survey.findMany({
            where: { ...this.access.surveys(user), deletedAt: null, archivedAt: null, phoneAppAt: { not: null } },
          });
    const dayStart = new Date(Date.now() - 24 * 3_600_000);
    return Promise.all(
      surveys
        .filter((s) => s.tenantId === user.tenantId)
        .map(async (s) => ({
          id: s.id,
          name: s.name,
          status: s.status,
          live: s.status === 'LIVE',
          myCallsToday: await this.prisma.catiCase.count({
            where: { surveyId: s.id, source: PHONE_APP, createdById: user.id, updatedAt: { gte: dayStart } },
          }),
          myCallbacks: await this.prisma.catiCase.count({
            where: { surveyId: s.id, source: PHONE_APP, createdById: user.id, status: 'CALLBACK' },
          }),
          ...(await this.recording(s.id)),
        })),
    );
  }

  /**
   * Start a call with details the interviewer typed in. The call is a CATI case held by the
   * interviewer; the app then uses the CATI endpoints to dial, interview and save the outcome.
   */
  async start(user: AuthUser, surveyId: string, input: { name: string; phone: string; note?: string }) {
    const s = await this.callable(user, surveyId);
    if (s.status !== 'LIVE') throw new ConflictException('This survey is not live. It may be on hold.');
    const phone = normalizePhone(input.phone);
    if (!phone) throw new ConflictException('Enter a valid phone number (digits, with + and the country code if abroad).');
    const hash = phoneHash(user.tenantId, phone);
    if (await this.prisma.doNotCall.findUnique({ where: { tenantId_phoneHash: { tenantId: user.tenantId, phoneHash: hash } } }))
      throw new ConflictException('This number is on your organization’s do-not-call list.');
    const note = input.note?.trim().slice(0, 500);
    const c = await this.prisma.catiCase.create({
      data: {
        tenantId: user.tenantId,
        surveyId: s.id,
        code: `PH-${randomBytes(5).toString('hex').toUpperCase()}`,
        phoneSealed: this.secrets.seal(phone),
        phoneHint: phone.slice(-3),
        phoneHash: hash,
        name: input.name.trim().slice(0, 120),
        data: note ? { note } : {},
        status: 'IN_CALL',
        lockedById: user.id,
        lockedUntil: new Date(Date.now() + CASE_LEASE_MS),
        source: PHONE_APP,
        createdById: user.id,
      },
    });
    await this.audit.record(user, 'phone.call_start', 'survey', s.id, { caseId: c.id, code: c.code });
    return this.cati.openedCase(user, c);
  }

  /** The interviewer's own phone-app calls on a survey (newest first), for "My calls" and callbacks. */
  async mine(user: AuthUser, surveyId: string) {
    const s = await this.callable(user, surveyId);
    const cases = await this.prisma.forTenant(user.tenantId).catiCase.findMany({
      where: { surveyId: s.id, tenantId: user.tenantId, source: PHONE_APP, createdById: user.id },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
    return this.present(user.tenantId, cases);
  }

  /** Call a callback or retry again: the interviewer takes the call back (only their own). */
  async again(user: AuthUser, caseId: string) {
    const c = await this.prisma.catiCase.findFirst({ where: { id: caseId, tenantId: user.tenantId, source: PHONE_APP } });
    if (!c) throw new NotFoundException('Call not found');
    const s = await this.callable(user, c.surveyId);
    if (s.status !== 'LIVE') throw new ConflictException('This survey is not live. It may be on hold.');
    if (c.createdById !== user.id) throw new ForbiddenException('This call belongs to another interviewer.');
    if (!c.phoneSealed) throw new ConflictException('The phone number of this call was erased');
    if (c.status === 'DONE' || c.status === 'CLOSED') throw new ConflictException('This call is finished.');
    const now = new Date();
    const taken = await this.prisma.catiCase.updateMany({
      where: {
        id: c.id,
        OR: [
          { status: { in: ['PENDING', 'CALLBACK'] } },
          { status: 'IN_CALL', lockedById: user.id },
          { status: 'IN_CALL', lockedUntil: { lt: now } },
        ],
      },
      data: { status: 'IN_CALL', lockedById: user.id, lockedUntil: new Date(now.getTime() + CASE_LEASE_MS) },
    });
    if (!taken.count) throw new ConflictException('This call is open somewhere else.');
    return this.cati.openedCase(user, await this.prisma.catiCase.findUniqueOrThrow({ where: { id: c.id } }));
  }
}
