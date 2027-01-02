import { Prisma, type PlatformOidc } from '@zapx/db';
import { randomBytes } from 'node:crypto';
import type { z } from 'zod';
import type { AuthUser } from '../auth/auth.types';
import { SsoError } from '../auth/sso-error';
import { type SsoService } from '../auth/sso.service';
import { type AuditService } from '../common/audit.service';
import { guardedFetch } from '../common/net-guard';
import { type PrismaService } from '../common/prisma.service';
import { config } from '../config';
import { Logger } from '../http/logger';
import { needsClientSecret, type OidcButton, type oidcSaveSchema, type OidcStatus } from '../master/contract';
import { type SecretBox } from './secret-box';

const ROW = { id: 'platform' };
const TIMEOUT_MS = 5_000;
const SIGN_INS_KEPT_MS = 30 * 24 * 3600_000;

export const oidcUrl = (path: string) => `${config().STUDIO_URL.replace(/\/$/, '')}/api/auth/oidc/${path}`;
export const oidcCallbackUrl = () => oidcUrl('callback');
export type OidcResult = 'signed-in' | 'refused';

/**
 * The application-wide sign-in through the company's own OpenID Connect server (ADR 0107): its settings, for the
 * SampCode Console and the Master Console. Signing in itself is in auth/oidc-sign-in.service.ts. The provider an
 * organization connects for its own staff (TenantSso) is separate and is not read or changed here.
 */
export class PlatformOidcService {
  private readonly log = new Logger('PlatformOidc');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly secrets: SecretBox,
    private readonly sso: SsoService,
  ) {}

  /** The server that is saved, also while signing in is switched off. */
  async issuer(): Promise<string | null> {
    return (await this.prisma.platformOidc.findUnique({ where: ROW, select: { issuer: true } }))?.issuer ?? null;
  }

  /** The settings, when people may sign in this way now. */
  async live(): Promise<PlatformOidc | null> {
    const s = await this.prisma.platformOidc.findUnique({ where: ROW });
    return s?.enabled ? s : null;
  }

  buttons(s: PlatformOidc) {
    return s.buttons as unknown as OidcButton[];
  }

  async status(): Promise<OidcStatus> {
    const [s, recent] = await Promise.all([
      this.prisma.platformOidc.findUnique({ where: ROW }),
      this.prisma.oidcSignIn.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 20 }),
    ]);
    return {
      version: String(s?.revision ?? 0),
      live: !!s?.enabled,
      enabled: !!s?.enabled,
      source: s ? 'saved' : 'none',
      locked: null,
      issuer: s?.issuer ?? null,
      clientId: s?.clientId ?? null,
      hasSecret: !!s?.clientSecretSealed,
      buttons: s ? this.buttons(s) : [],
      buttonsFromServer: false,
      newAccounts: 'off',
      newAccountChoices: [
        {
          value: 'off',
          label: 'Existing accounts only',
          description: 'Someone without an account is told that there is none. New clients register on the Sampledge website.',
        },
      ],
      redirectUris: [oidcCallbackUrl()],
      lastTest: s?.testAt ? { at: s.testAt.toISOString(), ok: !!s.testOk, message: s.testMessage ?? '' } : null,
      recent: recent.map((r) => ({
        at: r.createdAt.toISOString(),
        email: r.email,
        button: r.button,
        result: r.result as OidcResult,
        detail: r.detail,
      })),
    };
  }

  async save(actor: AuthUser, { baseVersion, settings }: z.infer<typeof oidcSaveSchema>) {
    const before = await this.prisma.platformOidc.findUnique({ where: ROW });
    const answer = async (outcome: 'applied' | 'refused' | 'conflict', message?: string, fields?: Record<string, string>) => ({
      outcome,
      ...(message ? { message } : {}),
      ...(fields ? { fields } : {}),
      status: await this.status(),
    });
    const changed = 'Someone else changed the sign-in settings. Look at the new ones and try again.';
    if (baseVersion !== String(before?.revision ?? 0)) return answer('conflict', changed);

    const { clientSecret, buttons, newAccounts, ...next } = settings;
    const fields: Record<string, string> = {};
    if (!clientSecret && !before) fields.clientSecret = 'Enter the client secret';
    else if (needsClientSecret({ issuer: before?.issuer ?? null, clientId: before?.clientId ?? null }, settings))
      fields.clientSecret = 'Enter the client secret again, because the server or the client changed';
    if (newAccounts !== 'off') fields.newAccounts = 'New clients register on the Sampledge website';
    await this.sso.checkUrl(next.issuer, 'address').catch((e: unknown) => {
      if (!(e instanceof SsoError)) throw e;
      fields.issuer = e.message;
    });
    if (Object.keys(fields).length) return answer('refused', 'Some values cannot be used', fields);

    const other = !before || before.issuer !== next.issuer || before.clientId !== next.clientId;
    const data = {
      ...next,
      buttons: buttons as unknown as Prisma.InputJsonValue,
      ...(clientSecret ? { clientSecretSealed: this.secrets.seal(clientSecret) } : {}),
      ...(other || clientSecret ? { testAt: null, testOk: null, testMessage: null } : {}),
    };
    try {
      if (!before) await this.prisma.platformOidc.create({ data: { ...ROW, ...data, clientSecretSealed: data.clientSecretSealed! } });
      else {
        const { count } = await this.prisma.platformOidc.updateMany({
          where: { ...ROW, revision: before.revision },
          data: { ...data, revision: { increment: 1 } },
        });
        if (!count) return answer('conflict', changed);
      }
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(e.code)) return answer('conflict', changed);
      throw e;
    }
    // Sign-ins that are under way started with the old settings.
    if (other || !next.enabled) await this.prisma.oidcFlow.deleteMany({});
    await this.audit.record(actor, 'platform.oidc_saved', 'integration', 'oidc', {
      enabled: next.enabled,
      issuer: next.issuer,
      clientId: next.clientId,
      buttons: buttons.map((b) => b.id),
      secretChanged: !!clientSecret,
    });
    return answer('applied');
  }

  /** Reads the server's own description and keys, then asks it about a made-up code: that needs the right client and secret. */
  async test(actor: AuthUser) {
    const s = await this.prisma.platformOidc.findUnique({ where: ROW });
    if (!s) return { ok: false, message: 'Save the settings first.', status: await this.status() };
    let ok = false;
    let message: string;
    try {
      const doc = await this.discover(s, true);
      const keys = (await this.fetch(doc.jwks_uri)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)) as { keys?: unknown[] } | null;
      if (!keys?.keys?.length) throw new SsoError('The OIDC server publishes no signing keys.');
      const { error } = await this.exchange(s, doc, 'sampcode-settings-check', randomBytes(32).toString('base64url'));
      if (error === 'invalid_grant') [ok, message] = [true, 'The OIDC server answers and accepts the client ID and secret.'];
      else if (error === 'invalid_client' || error === 'unauthorized_client')
        message = 'The OIDC server did not accept the client ID or the client secret.';
      else if (error === 'redirect_uri_mismatch') message = 'The return address of SampCode is not registered on the OIDC server.';
      else message = 'The OIDC server answered, but did not confirm the client ID and secret.';
    } catch (e) {
      if (!(e instanceof SsoError)) this.log.warn(`OIDC check failed: ${(e as Error).message}`);
      message = e instanceof SsoError ? e.message.slice(0, 500) : 'The check failed. Try again.';
    }
    // Settings that were changed meanwhile were not the ones tested.
    await this.prisma.platformOidc.updateMany({
      where: { ...ROW, revision: s.revision },
      data: { testAt: new Date(), testOk: ok, testMessage: message },
    });
    await this.audit.record(actor, 'platform.oidc_tested', 'integration', 'oidc', { ok, message });
    return { ok, message, status: await this.status() };
  }

  async discover(s: PlatformOidc, fresh = false) {
    const doc = (await this.sso.discover(s.issuer, fresh)) as Awaited<ReturnType<SsoService['discover']>> & {
      token_endpoint_auth_methods_supported?: string[];
    };
    // The ID token names the issuer exactly as the server writes it, so a missing slash must be corrected here.
    if (doc.issuer !== s.issuer)
      throw new SsoError(`The OIDC server calls itself ${doc.issuer.slice(0, 200)}. Enter exactly that address.`);
    return doc;
  }

  fetch(url: string, init: Parameters<typeof guardedFetch>[1] = {}) {
    return guardedFetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      allowPrivate: config().SSO_ALLOW_INSECURE_ISSUER,
    });
  }

  /** Trades a code for the ID token. The server's own error text is never shown, only its short error code is used. */
  async exchange(
    s: PlatformOidc,
    doc: Awaited<ReturnType<PlatformOidcService['discover']>>,
    code: string,
    verifier: string,
  ): Promise<{ idToken?: string; error?: string }> {
    const secret = this.secrets.open(s.clientSecretSealed);
    const methods = doc.token_endpoint_auth_methods_supported;
    const inBody = !!methods?.includes('client_secret_post') && !methods.includes('client_secret_basic');
    const basic = [s.clientId, secret].map((v) => new URLSearchParams({ v }).toString().slice(2)).join(':');
    const res = await this.fetch(doc.token_endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        ...(inBody ? {} : { Authorization: `Basic ${Buffer.from(basic).toString('base64')}` }),
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: oidcCallbackUrl(),
        code_verifier: verifier,
        ...(inBody ? { client_id: s.clientId, client_secret: secret } : {}),
      }).toString(),
    }).catch(() => {
      throw new SsoError('The OIDC server could not be reached. Try again.');
    });
    const body = (await res.json().catch(() => ({}))) as { id_token?: unknown; error?: unknown };
    if (res.ok && typeof body.id_token === 'string') return { idToken: body.id_token };
    return { error: typeof body.error === 'string' ? body.error : res.status === 401 ? 'invalid_client' : 'unknown' };
  }

  /** One line for the list of recent sign-ins. */
  async note(result: OidcResult, who: { email?: string | null; button?: string | null }, detail: string | null = null) {
    await this.prisma.oidcSignIn.create({
      data: { result, email: who.email?.slice(0, 254) ?? null, button: who.button ?? null, detail: detail?.slice(0, 500) ?? null },
    });
    await this.prisma.oidcSignIn.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - SIGN_INS_KEPT_MS) } } });
  }
}
