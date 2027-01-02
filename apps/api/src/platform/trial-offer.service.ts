import { createHash } from 'node:crypto';
import { Prisma, type TrialOffer } from '@zapx/db';
import type { z } from 'zod';
import type { AuthUser } from '../auth/auth.types';
import { type AuditService } from '../common/audit.service';
import { type PrismaService } from '../common/prisma.service';
import { emailProvider } from '../distribution/mailer';
import type { TrialSaveResult, trialSaveSchema, TrialStatus } from '../master/contract';
import { FEATURES, isFeatureKey, SURFACES, type Overrides } from '../super-admin/features';
import { type PlanCatalogService } from '../super-admin/plan-catalog.service';
import { type ClientInvitationService } from './client-invitation.service';

const ROW = { id: 'trial' };
const DEFAULT_DAYS = 14;
const LIMITS = [
  ['seats', 'Team seats'],
  ['interviewers', 'Interviewers'],
  ['liveSurveys', 'Live surveys'],
  ['completesPerMonth', 'Completes a month'],
] as const;

/**
 * What a free trial includes when the Master Samp Console starts one (ADR 0106): the days, the plan, and features that
 * differ from the plan. Limits come with the plan, as for every organization. The ordinary sign-up does not use this.
 */
export class TrialOfferService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly catalog: PlanCatalogService,
    private readonly invitations: ClientInvitationService,
  ) {}

  private async offer() {
    await this.catalog.refresh();
    const [row, plans] = await Promise.all([
      this.prisma.trialOffer.findUnique({ where: ROW }),
      this.prisma.subscriptionPlan.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
    ]);
    const plan = row?.plan ?? plans.find((p) => p.active)?.code ?? null;
    return { row, plans, plan, days: row?.days ?? DEFAULT_DAYS, chosen: chosenOf(row) };
  }

  /** Single sign-on also needs the plan's own permission, which no feature switch replaces. */
  private cannotAdd(planCode: string, key: string) {
    return key === 'sso' && !this.catalog.get(planCode).limits.sso;
  }

  async status(): Promise<TrialStatus> {
    const { plans, plan, days, chosen } = await this.offer();
    const known = plan !== null && plans.some((p) => p.code === plan);
    const contents = known ? this.catalog.get(plan) : null;
    const limitsOf = (code: string) => Object.fromEntries(LIMITS.map(([key]) => [key, this.catalog.get(code).limits[key]]));
    const shown = {
      days,
      plan,
      plans: plans
        .filter((p) => p.active || p.code === plan)
        .map((p) => ({
          value: p.code,
          label: p.name,
          // What another plan would set, to look at before it is saved.
          features: Object.fromEntries(FEATURES.filter((f) => this.cannotAdd(p.code, f.key)).map((f) => [f.key, false])),
          limits: limitsOf(p.code),
        })),
      features: FEATURES.map((f) => {
        const fixed = !contents || this.cannotAdd(plan!, f.key);
        return {
          key: f.key,
          label: f.label,
          group: f.group,
          included: !fixed && (chosen[f.key] ?? contents.webFeatures.includes(f.key)),
          fixed,
        };
      }),
      limits: contents ? LIMITS.map(([key, label]) => ({ key, label, value: contents.limits[key], min: 0, max: null, fixed: true })) : [],
    };
    return {
      version: createHash('sha256').update(JSON.stringify(shown)).digest('hex').slice(0, 32),
      blocked: !known
        ? 'Choose a plan for the trials first.'
        : !emailProvider()
          ? 'Email is not set up in SampCode, so a new client could not get in.'
          : (await this.invitations.enabled())
            ? null
            : 'The invitation to new clients is switched off in SampCode, so a new client could not get in.',
      appliesTo: 'new',
      ...shown,
    };
  }

  async save(actor: AuthUser, { baseVersion, settings }: z.infer<typeof trialSaveSchema>): Promise<TrialSaveResult> {
    // The row first: a change that lands in between then makes the version differ.
    const { row, plans, chosen } = await this.offer();
    const now = await this.status();
    const changed = 'Someone else changed the free trial. Look at the new settings and try again.';
    const conflict = async () => ({ outcome: 'conflict' as const, message: changed, status: await this.status() });
    if (baseVersion !== now.version) return conflict();

    const fields: Record<string, string> = {};
    const plan = plans.find((p) => p.code === settings.plan);
    const { days } = settings;
    if (days === null) fields.days = 'Enter the number of days';
    if (!plan || !(plan.active || plan.code === now.plan)) fields.plan = 'Choose a plan that is offered';
    for (const key of Object.keys(settings.limits))
      if (settings.limits[key] !== now.limits.find((l) => l.key === key)?.value) fields[key] = 'This comes with the plan. Change it there';
    const next = { ...chosen };
    for (const [key, on] of Object.entries(settings.features)) {
      if (!isFeatureKey(key)) fields[key] = 'SampCode has no such feature';
      else if (plan && on && this.cannotAdd(plan.code, key)) fields[key] = `The ${plan.name} plan does not allow this`;
      else next[key] = on;
    }
    if (!plan || days === null || Object.keys(fields).length)
      return { outcome: 'refused', message: 'Some values cannot be used', fields, status: now };

    // Only what differs from the plan is kept, so a feature added to the plan later reaches the trial as well.
    const differs = Object.fromEntries(Object.entries(next).filter(([k, on]) => on !== plan.webFeatures.includes(k)));
    const data = { days, plan: plan.code, features: differs };
    try {
      if (!row) await this.prisma.trialOffer.create({ data: { ...ROW, ...data } });
      else {
        const { count } = await this.prisma.trialOffer.updateMany({
          where: { ...ROW, revision: row.revision },
          data: { ...data, revision: { increment: 1 } },
        });
        if (!count) return conflict();
      }
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(e.code)) return conflict();
      throw e;
    }
    await this.audit.record(actor, 'platform.trial_offer_saved', 'plan', plan.code, {
      before: { days: now.days, plan: now.plan, features: chosen },
      after: data,
    });
    return { outcome: 'applied', status: await this.status() };
  }

  /** What the next trial gets. Call status() first: it says when none can be started. */
  async contents(): Promise<{ days: number; plan: string; overrides: Overrides }> {
    const { plan, days, chosen } = await this.offer();
    const overrides: Overrides = {};
    for (const s of SURFACES) {
      const on = Object.entries(chosen).filter(([k]) => FEATURES.find((f) => f.key === k)?.surfaces.includes(s));
      if (on.length) overrides[s] = Object.fromEntries(on);
    }
    return { days, plan: plan!, overrides };
  }
}

const chosenOf = (row: TrialOffer | null): Record<string, boolean> =>
  Object.fromEntries(
    Object.entries((row?.features ?? {}) as Record<string, boolean>).filter(([k, v]) => isFeatureKey(k) && typeof v === 'boolean'),
  );
