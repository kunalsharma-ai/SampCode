/**
 * What the SampCode Console adds to the services it shares with the super admin pages (ADR 0106): what a change to a
 * client would do before it is made, the online-payment check, and limits on who may touch the operator's own people.
 */
import type { AuthUser } from '../auth/auth.types';
import { type PrismaService } from '../common/prisma.service';
import { ConflictException, ForbiddenException, NotFoundException } from '../http/errors';
import { integration } from '../platform/integrations';
import { paysOnline, readPlanRequest, usageIssues, type PlanBillingService } from '../plans/plan-billing.service';
import { type PlanCatalogService } from '../super-admin/plan-catalog.service';
import { type SuperAdminService } from '../super-admin/super-admin.service';
import type { OrgPatch } from '../super-admin/super-admin.schemas';
import { mayRun, NOTICES_OFF } from '../platform/controls';

const ONLINE =
  'This client pays online through Stripe, and Stripe sets the plan. Change or cancel the subscription in Stripe; the plan here follows by itself.';
/** A queued job normally starts within seconds. */
const JOB_LATE_MS = 10 * 60_000;

export class ConsoleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly superAdmin: SuperAdminService,
    private readonly catalog: PlanCatalogService,
    private readonly billing: PlanBillingService,
  ) {}

  private async client(id: string) {
    const t = await this.prisma.tenant.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Organization not found');
    return t;
  }

  // ---- Changing a client -----------------------------------------------------------------------

  /** What saving `patch` would change, what to watch out for, and why it is refused when it is. Changes nothing. */
  async preview(id: string, patch: OrgPatch) {
    const t = await this.client(id);
    const changes: Array<{ label: string; from: string; to: string }> = [];
    const warnings: string[] = [];
    let refused: string | null = null;
    const add = (label: string, from: string, to: string) => from !== to && changes.push({ label, from, to });
    const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : 'No end date');

    if (patch.name !== undefined) add('Name', t.name, patch.name);
    if (patch.plan !== undefined && patch.plan !== t.plan) {
      const [from, to] = [this.catalog.get(t.plan), this.catalog.get(patch.plan)];
      add('Plan', from.name, to.name);
      if (paysOnline(t)) refused = ONLINE;
      const usage = await this.billing.usage(id);
      const limits = { seats: 'team members', interviewers: 'interviewers', liveSurveys: 'live surveys' } as const;
      const { blockers, warnings: notes } = usageIssues(to.limits, usage);
      for (const b of blockers)
        warnings.push(
          `The client has ${b.used} ${limits[b.limit as keyof typeof limits]}; ${to.name} allows ${b.allowed}. Nothing is removed, but they cannot add more.`,
        );
      for (const n of notes)
        warnings.push(
          n.limit === 'completesPerMonth'
            ? `The client has ${n.used} completes this month; ${to.name} allows ${n.allowed}. Their surveys close to new respondents until next month.`
            : `The client uses ${n.limit === 'sso' ? 'single sign-on' : 'SCIM provisioning'}, which ${to.name} does not include.`,
        );
      const lost = new Set(
        [...from.webFeatures, ...from.mobileFeatures].filter((k) => !to.webFeatures.includes(k) && !to.mobileFeatures.includes(k)),
      );
      if (lost.size) warnings.push(`${lost.size} feature${lost.size === 1 ? '' : 's'} of ${from.name} are not in ${to.name}.`);
    }
    if (patch.subscriptionStatus !== undefined) add('Subscription', t.subscriptionStatus, patch.subscriptionStatus);
    if (patch.subscriptionEndsAt !== undefined)
      add('Ends on', day(t.subscriptionEndsAt), day(patch.subscriptionEndsAt ? new Date(patch.subscriptionEndsAt) : null));
    if (patch.notes !== undefined && patch.notes !== t.adminNotes) changes.push({ label: 'Notes', from: '', to: 'Changed' });
    if (!refused && paysOnline(t) && changes.some((c) => c.label === 'Subscription' || c.label === 'Ends on'))
      warnings.push('This client pays online. This changes the record in SampCode only; Stripe keeps charging as before.');
    return { changes, warnings, refused };
  }

  async updateOrganization(actor: AuthUser, id: string, patch: OrgPatch) {
    const t = await this.client(id);
    if (patch.plan !== undefined && patch.plan !== t.plan && paysOnline(t))
      throw new ConflictException({ message: ONLINE, code: 'PAYS_ONLINE' });
    return this.superAdmin.updateOrganization(actor, id, patch);
  }

  /**
   * Members of the organization that runs the installation manage its integrations, and its super admins manage every
   * client. Only an owner may change them, or a narrower Console role could make itself a super admin.
   */
  async mayChangeMembers(by: { role: string }, tenantId: string) {
    if (by.role === 'OWNER') return;
    if ((await this.client(tenantId)).platformOperator)
      throw new ForbiddenException({
        message: 'Only a Console owner can change members of the operator organization',
        code: 'CONSOLE_PERMISSION',
      });
  }

  async mayChangeMember(by: { role: string }, userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { tenantId: true } });
    if (!u) throw new NotFoundException('Member not found');
    await this.mayChangeMembers(by, u.tenantId);
  }

  // ---- Billing ---------------------------------------------------------------------------------

  /** Clients who pay online, and plan changes clients asked for. Revenue stays in Stripe and is not estimated here. */
  async billingOverview() {
    const rows = await this.prisma.tenant.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        plan: true,
        billingSubscriptionId: true,
        billingStatus: true,
        billingPeriodEnd: true,
        planChangeRequest: true,
      },
    });
    const planName = (code: string) => this.catalog.get(code).name;
    return {
      stripeOn: integration('stripe').enabled,
      online: rows
        .filter((t) => t.billingSubscriptionId)
        .map((t) => ({
          id: t.id,
          name: t.name,
          planName: planName(t.plan),
          status: t.billingStatus,
          periodEnd: t.billingPeriodEnd,
          ended: !paysOnline(t),
        })),
      requests: rows.flatMap((t) => {
        const r = readPlanRequest(t.planChangeRequest);
        return r
          ? [
              {
                id: t.id,
                name: t.name,
                planName: planName(t.plan),
                wants: planName(r.plan),
                at: r.requestedAt,
                by: r.requestedByName ?? r.requestedByEmail,
              },
            ]
          : [];
      }),
    };
  }

  // ---- Health ----------------------------------------------------------------------------------

  async health() {
    const day = new Date(Date.now() - 86_400_000);
    try {
      await this.prisma.ping();
    } catch {
      return { status: 'down' as const, checks: [{ name: 'Database', ok: false, detail: 'The database does not answer' }] };
    }
    const [late, failedJobs, failedEmails] = await Promise.all([
      // While SampCode is closed on purpose, jobs are meant to wait.
      mayRun() && this.prisma.job.count({ where: { status: 'QUEUED', createdAt: { lt: new Date(Date.now() - JOB_LATE_MS) } } }),
      this.prisma.job.count({ where: { status: 'FAILED', finishedAt: { gte: day } } }),
      this.prisma.supportTicket.count({ where: { emailState: 'FAILED', emailError: { not: NOTICES_OFF }, createdAt: { gte: day } } }),
    ]);
    const checks: Array<{ name: string; ok: boolean; detail?: string }> = [
      { name: 'Database', ok: true },
      { name: 'Background work', ok: !late, ...(late ? { detail: `${late} job(s) have waited more than 10 minutes` } : {}) },
      { name: 'Exports and other jobs', ok: !failedJobs, ...(failedJobs ? { detail: `${failedJobs} failed in the last 24 hours` } : {}) },
      { name: 'Support emails', ok: !failedEmails, ...(failedEmails ? { detail: `${failedEmails} failed in the last 24 hours` } : {}) },
    ];
    return { status: checks.every((c) => c.ok) ? ('ok' as const) : ('degraded' as const), checks };
  }
}
