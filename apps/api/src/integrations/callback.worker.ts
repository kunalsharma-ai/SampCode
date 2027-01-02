import { Logger } from '../http/logger';
import type { OnApplicationBootstrap, OnModuleDestroy } from '../http/lifecycle';
import type { OutboundCallback } from '@zapx/db';
import { adapterFor, retryDelayMs, DEFAULT_RETRY_POLICY, type PlannedCallback } from '@zapx/redirect-core';
import { config } from '../config';
import { type SecretBox } from '../platform/secret-box';
import { toIntegrationConfig } from './integration-config';
import { type RedirectRepository } from './redirect.repository';
import { type RedirectService } from './redirect.service';
import { type HttpDelivery } from './http-delivery';
import { type WebhookService, type WebhookRun } from './webhook.service';
import { mayRun } from '../platform/controls';

const LEASE_MS = 120_000;
const BATCH = 25;

export interface WorkerRun {
  delivered: number;
  retrying: number;
  failed: number;
  dead: number;
  abandoned: number;
  webhooks: WebhookRun;
}

export class CallbackWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('Callbacks');
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<WorkerRun> | null = null;

  constructor(
    private readonly repo: RedirectRepository,
    private readonly redirects: RedirectService,
    private readonly http: HttpDelivery,
    private readonly box: SecretBox,
    private readonly webhooks: WebhookService,
  ) {}

  onApplicationBootstrap() {
    if (config().CALLBACK_WORKER !== 'on') return;
    this.start();
  }

  start() {
    if (this.timer) return;
    const cfg = config();
    this.timer = setInterval(
      () => void this.runOnce().catch((e) => this.log.error(`Worker run failed: ${(e as Error).message}`)),
      cfg.CALLBACK_POLL_MS,
    );
    this.timer.unref();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.running?.catch(() => undefined);
  }

  /** One pass. Concurrent calls share the pass in progress. */
  runOnce(): Promise<WorkerRun> {
    if (!this.running) {
      this.running = this.pass().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async pass(): Promise<WorkerRun> {
    const run: WorkerRun = {
      delivered: 0,
      retrying: 0,
      failed: 0,
      dead: 0,
      abandoned: 0,
      webhooks: { delivered: 0, retrying: 0, failed: 0, dead: 0 },
    };
    if (!mayRun()) return run;
    const cutoff = new Date(Date.now() - config().ABANDON_AFTER_MINUTES * 60_000);
    for (const r of await this.repo.abandonStale(cutoff, 200)) {
      run.abandoned++;
      await this.redirects.outcomeRecorded(r, 'partial');
    }
    for (let round = 0; round < 4 && mayRun(); round++) {
      const due = await this.repo.claimDue(BATCH, LEASE_MS);
      if (due.length === 0) break;
      for (const cb of due) {
        if (!mayRun()) return run;
        run[await this.deliver(cb)]++;
      }
    }
    run.webhooks = await this.webhooks.deliverDue();
    return run;
  }

  private async deliver(cb: OutboundCallback): Promise<'delivered' | 'retrying' | 'failed' | 'dead'> {
    const ctx = await this.repo.vendorContext(cb.vendorId);
    const now = new Date();
    const finish = async (
      state: OutboundCallback['state'],
      httpStatus: number | null,
      error: string | null,
      ms: number,
      next: Date | null = null,
    ) => {
      await this.repo.saveAttempt(cb, {
        state,
        httpStatus,
        error,
        nextAttemptAt: next,
        log: { at: now.toISOString(), httpStatus, error, ms },
      });
    };
    if (!ctx) {
      await finish('FAILED', null, 'vendor no longer exists', 0);
      return 'failed';
    }
    const cfg = toIntegrationConfig(ctx.vendor, ctx.project, ctx.tenant, this.box, ctx.company);
    if (cfg.kind !== cb.integration) {
      await finish('FAILED', null, `vendor integration changed to ${cfg.kind}`, 0);
      return 'failed';
    }
    if (cfg.kind !== 'DIRECT' && !cfg.clientSecret) {
      await finish('FAILED', null, `${cfg.kind} client secret is missing or cannot be decrypted`, 0);
      return 'failed';
    }
    const adapter = adapterFor(cfg);
    const planned: PlannedCallback = {
      method: cb.method as PlannedCallback['method'],
      url: cb.url,
      payload: cb.payload as Record<string, string> | null,
    };
    const spec = adapter.prepare(cfg, planned, cb.idempotencyKey, now.getTime());
    const result = await this.http.send(spec);
    const verdict = result.permanent ? 'permanent' : adapter.classify(result.httpStatus);

    if (verdict === 'delivered') {
      await finish('DELIVERED', result.httpStatus, null, result.ms);
      return 'delivered';
    }
    if (verdict === 'permanent' || verdict === 'conflict') {
      const error = verdict === 'conflict' ? 'conflict: the partner already recorded a different status' : result.error;
      await finish('FAILED', result.httpStatus, error, result.ms);
      this.log.warn(`Callback ${cb.id} failed permanently: ${error}`);
      return 'failed';
    }
    const attempts = cb.attempts + 1;
    if (attempts >= cb.maxAttempts) {
      await finish('DEAD', result.httpStatus, result.error, result.ms);
      this.log.warn(`Callback ${cb.id} dead-lettered after ${attempts} attempts: ${result.error}`);
      return 'dead';
    }
    const next = new Date(Date.now() + retryDelayMs(attempts, { ...DEFAULT_RETRY_POLICY, maxAttempts: cb.maxAttempts }));
    await finish('PENDING', result.httpStatus, result.error, result.ms, next);
    return 'retrying';
  }
}
