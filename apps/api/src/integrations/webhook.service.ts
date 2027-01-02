import { Logger } from '../http/logger';
import { randomUUID } from 'node:crypto';
import type { Prisma, WebhookDelivery } from '@zapx/db';
import { DEFAULT_RETRY_POLICY, retryDelayMs, type RedirectStatus } from '@zapx/redirect-core';
import { type PrismaService } from '../common/prisma.service';
import { type SecretBox } from '../platform/secret-box';
import { type HttpDelivery } from './http-delivery';
import { type AutomationQueue } from '../automation/automation.queue';
import { type EmailSettingsService } from '../notifications/email-settings.service';
import { SIGNATURE_HEADER, signWebhook } from './webhook-signing';
import { claim } from '../common/mongo-compat';
import { mayRun } from '../platform/controls';

export const WEBHOOK_EVENTS = [
  'response.finished',
  'response.review_decided',
  'survey.published',
  'survey.status_changed',
  // Blueprint phase 5.
  'quota.full',
  'automation.fired',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
/** Sent only by "Send test event"; not subscribable. */
export const TEST_EVENT = 'webhook.test';

const LEASE_MS = 120_000;
const BATCH = 25;

export interface WebhookRun {
  delivered: number;
  retrying: number;
  failed: number;
  dead: number;
}

export class WebhookService {
  private readonly log = new Logger('Webhooks');

  constructor(
    private readonly prisma: PrismaService,
    private readonly http: HttpDelivery,
    private readonly box: SecretBox,
    private readonly automation: AutomationQueue,
    /** Settings > Email notifications (ADR 0074); optional so tests can build the service without it. */
    private readonly email?: EmailSettingsService,
  ) {}

  /** Queue an event for every active webhook of the tenant subscribed to it. */
  async emit(tenantId: string, event: WebhookEvent, data: Record<string, unknown>): Promise<number> {
    return (await this.emitDetailed(tenantId, event, data)).length;
  }

  /** Same as `emit`, and says which delivery was queued for which webhook (Supply360 keeps its own, ADR 0096). */
  async emitDetailed(
    tenantId: string,
    event: WebhookEvent,
    data: Record<string, unknown>,
  ): Promise<Array<{ webhookId: string; deliveryId: string }>> {
    // Blueprint phase 5: automation rules see the same events (never throws either).
    await this.automation.enqueue(tenantId, event, data);
    // Settings > Email: notification emails for the same events (never throws either).
    await this.email?.enqueue(tenantId, event, data);
    try {
      const hooks = await this.prisma.webhook.findMany({ where: { tenantId, active: true, events: { has: event } }, select: { id: true } });
      if (hooks.length === 0) return [];
      const rows = hooks.map((h) => this.row(tenantId, h.id, event, data));
      await this.prisma.webhookDelivery.createMany({ data: rows });
      return rows.map((r) => ({ webhookId: r.webhookId, deliveryId: r.id as string }));
    } catch (e) {
      this.log.error(`Could not queue ${event}: ${(e as Error).message}`);
      return [];
    }
  }

  /**
   * Queue one event for one webhook only, without automation rules or emails (Supply360's Send again, ADR 0096):
   * the event already happened once, only that receiver needs to hear it again.
   */
  async sendTo(tenantId: string, webhookId: string, event: WebhookEvent, data: Record<string, unknown>) {
    return this.prisma.webhookDelivery.create({ data: this.row(tenantId, webhookId, event, data) });
  }

  /** Queue a test event for one webhook, whatever it subscribes to. */
  async test(tenantId: string, webhookId: string) {
    return this.prisma.webhookDelivery.create({
      data: this.row(tenantId, webhookId, TEST_EVENT, { message: 'Test event from SampCode. No action is needed.' }),
    });
  }

  private row(tenantId: string, webhookId: string, event: string, data: Record<string, unknown>): Prisma.WebhookDeliveryCreateManyInput {
    const id = randomUUID();
    return {
      id,
      tenantId,
      webhookId,
      event,
      maxAttempts: DEFAULT_RETRY_POLICY.maxAttempts,
      payload: { id, type: event, createdAt: new Date().toISOString(), data } as Prisma.InputJsonValue,
    };
  }

  /**
   * A response reached a final outcome (any mode). Reads the row fresh, so the score and review
   * state are the stored ones. A complete later rejected in review sends response.review_decided
   * instead of a second response.finished.
   */
  async responseFinished(responseId: string, status: RedirectStatus) {
    try {
      const r = await this.prisma.response.findUnique({
        where: { id: responseId },
        select: {
          id: true,
          tenantId: true,
          surveyId: true,
          uid: true,
          isTest: true,
          mode: true,
          qualityScore: true,
          reviewState: true,
          completedAt: true,
          quotaCells: true,
          versionId: true,
          survey: { select: { projectId: true } },
          vendor: { select: { code: true } },
        },
      });
      if (!r || r.isTest || r.reviewState === 'REJECTED') return;
      await this.emit(r.tenantId, 'response.finished', {
        responseId: r.id,
        surveyId: r.surveyId,
        projectId: r.survey.projectId,
        status,
        mode: r.mode,
        vendor: r.vendor?.code ?? null,
        uid: r.uid,
        qualityScore: r.qualityScore,
        reviewState: r.reviewState,
        finishedAt: (r.completedAt ?? new Date()).toISOString(),
      });
      if (status === 'complete' && r.quotaCells.length) await this.quotasFilled(r);
    } catch (e) {
      this.log.error(`Could not queue response.finished for ${responseId}: ${(e as Error).message}`);
    }
  }

  /** Blueprint phase 5: quota.full when this complete took the last place of a quota cell. */
  private async quotasFilled(r: {
    tenantId: string;
    surveyId: string;
    versionId: string;
    quotaCells: string[];
    survey: { projectId: string };
  }) {
    const counts = await this.prisma.quotaCount.findMany({ where: { surveyId: r.surveyId, quotaId: { in: r.quotaCells } } });
    const version = await this.prisma.surveyVersion.findUnique({ where: { id: r.versionId }, select: { definition: true } });
    const quotas = (
      (version?.definition as { quotas?: Array<{ id: string; label?: string; target: number }> } | null)?.quotas ?? []
    ).filter((q) => r.quotaCells.includes(q.id));
    for (const q of quotas) {
      const c = counts.find((x) => x.quotaId === q.id);
      const target = c?.targetOverride ?? q.target;
      // Exactly at target: the complete that filled it (later completes are refused by the quota).
      if (c && target > 0 && c.count === target)
        await this.emit(r.tenantId, 'quota.full', {
          surveyId: r.surveyId,
          projectId: r.survey.projectId,
          quotaId: q.id,
          label: q.label ?? q.id,
          count: c.count,
          target,
        });
    }
  }

  // ---- Delivery -------------------------------------------------------------------------------

  async deliverDue(): Promise<WebhookRun> {
    const run: WebhookRun = { delivered: 0, retrying: 0, failed: 0, dead: 0 };
    for (let round = 0; round < 4 && mayRun('webhooks'); round++) {
      // Lease: pushing nextAttemptAt forward keeps other workers away until it expires.
      const now = new Date();
      const ids = await claim(
        this.prisma.webhookDelivery,
        { state: 'PENDING', nextAttemptAt: { lte: now } },
        { nextAttemptAt: 'asc' },
        BATCH,
        { nextAttemptAt: new Date(now.getTime() + LEASE_MS) },
      );
      const due = await this.prisma.webhookDelivery.findMany({ where: { id: { in: ids } }, orderBy: { createdAt: 'asc' } });
      if (due.length === 0) break;
      for (const d of due) {
        if (!mayRun('webhooks')) return run;
        run[await this.deliver(d)]++;
      }
    }
    return run;
  }

  private async deliver(d: WebhookDelivery): Promise<keyof WebhookRun> {
    const hook = await this.prisma.webhook.findUnique({ where: { id: d.webhookId } });
    const save = (state: WebhookDelivery['state'], httpStatus: number | null, error: string | null, next: Date | null = null) =>
      this.prisma.webhookDelivery.update({
        where: { id: d.id },
        data: {
          state,
          attempts: { increment: 1 },
          lastHttpStatus: httpStatus,
          lastError: error,
          nextAttemptAt: next ?? undefined,
          deliveredAt: state === 'DELIVERED' ? new Date() : undefined,
        },
      });
    if (!hook || (!hook.active && d.event !== TEST_EVENT)) {
      await save('FAILED', null, hook ? 'webhook is paused' : 'webhook was deleted');
      return 'failed';
    }
    let secret: string;
    try {
      secret = this.box.open(hook.secretEnc);
    } catch {
      await save('FAILED', null, 'signing secret cannot be decrypted (was SECRETS_KEY changed?)');
      return 'failed';
    }
    const body = JSON.stringify(d.payload);
    const result = await this.http.send({
      method: 'POST',
      url: hook.url,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'ZAPX-Webhooks/1',
        'X-Zapx-Event': d.event,
        'X-Zapx-Delivery': d.id,
        [SIGNATURE_HEADER]: signWebhook(secret, body, Math.floor(Date.now() / 1000)),
      },
      body,
    });
    const s = result.httpStatus;
    if (s !== null && s >= 200 && s < 300) {
      await save('DELIVERED', s, null);
      return 'delivered';
    }
    const transient = !result.permanent && (s === null || s === 408 || s === 429 || s >= 500);
    if (!transient) {
      await save('FAILED', s, result.error);
      return 'failed';
    }
    const attempts = d.attempts + 1;
    if (attempts >= d.maxAttempts) {
      await save('DEAD', s, result.error);
      return 'dead';
    }
    await save(
      'PENDING',
      s,
      result.error,
      new Date(Date.now() + retryDelayMs(attempts, { ...DEFAULT_RETRY_POLICY, maxAttempts: d.maxAttempts })),
    );
    return 'retrying';
  }
}
