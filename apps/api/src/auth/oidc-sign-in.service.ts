import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, customFetch, jwtVerify, type JWTVerifyOptions } from 'jose';
import type { OidcFlow, PlatformOidc, Prisma, User } from '@zapx/db';
import { type AuditService } from '../common/audit.service';
import { type PrismaService } from '../common/prisma.service';
import { config } from '../config';
import { HttpException } from '../http/errors';
import { Logger } from '../http/logger';
import { oidcCallbackUrl, type PlatformOidcService } from '../platform/platform-oidc.service';
import { type SecretBox } from '../platform/secret-box';
import { type AccountService, IDENTITY_BLOCKED } from './account.service';
import { type IdentityService, type IdentitySession, madeUpPassword, NoAccessError } from './identity.service';
import { type PasswordResetService } from './password-reset.service';
import { SsoError } from './sso-error';
import { safeNext } from './sso.service';

export const OIDC_FLOW_MS = 10 * 60_000;
/** Signing out never waits longer than this for the identity server. */
const SIGN_OUT_MS = 3_000;
const LOGOUT_EVENT = 'http://schemas.openid.net/event/backchannel-logout';
const random = () => randomBytes(32).toString('base64url');
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const TOO_LATE = 'The sign-in took too long or was started in another browser. Try again.';
const OFF = 'This way to sign in is switched off.';

/** A person the OIDC server vouched for. */
type Person = IdentitySession & { email: string; name: string };
/** `after`: the session must count as newer than the ones that were just ended. */
export type SignedIn = { user: User; next: string; session: IdentitySession; after?: Date };
type Who = { email: string | null; button: string | null };
export interface StartOptions {
  button?: string;
  next?: unknown;
  /** Fills in the email on the server's page. */
  hint?: unknown;
  /** Asks again who it is, to come in with another Sampledge account. */
  again?: boolean;
}

/**
 * Signing in with a Sampledge account, through the company's own OpenID Connect server (ADR 0103): authorization code
 * with PKCE, state and nonce, kept on the server and bound to one browser. An account with the same email is linked
 * after its password was given once, because SampCode never confirmed the emails of its accounts. Nothing is created here.
 */
export class OidcSignInService {
  private readonly log = new Logger('OIDC');
  private readonly keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly oidc: PlatformOidcService,
    private readonly accounts: AccountService,
    private readonly identities: IdentityService,
    private readonly resets: PasswordResetService,
    private readonly secrets: SecretBox,
  ) {}

  /** What the sign-in page shows. An empty id is the general button. */
  async options() {
    const s = await this.oidc.live();
    if (!s) return { buttons: [], registerUrl: null };
    const buttons = this.oidc.buttons(s);
    const website = config().SAMPLEDGE_WEBSITE_URL?.replace(/\/$/, '');
    return {
      buttons: buttons.length ? buttons : [{ id: '', name: 'Sampledge account' }],
      registerUrl: website ? `${website}/register?product=sampcode` : null,
    };
  }

  start(o: StartOptions) {
    return this.begin(o);
  }

  /** A signed-in member links their own account, also when its email is another one. */
  async connect(user: User) {
    await this.identities.assertMember(user);
    return this.begin({ next: '/account' }, { userId: user.id });
  }

  /** From the page of an invitation or reset link, instead of choosing a password there. */
  async startWithLink(token: string) {
    const { row, user } = await this.resets.check(token);
    await this.identities.assertMember(user);
    return this.begin({ next: '/', hint: user.email }, { resetHash: row.tokenHash });
  }

  private async begin({ button, next, hint, again }: StartOptions, more: { userId?: string; resetHash?: string } = {}) {
    const s = await this.oidc.live();
    if (!s) throw new SsoError(OFF);
    if (button && !this.oidc.buttons(s).some((b) => b.id === button)) throw new SsoError('This way to sign in is not offered.');
    const doc = await this.oidc.discover(s);
    const [cookie, state, nonce, verifier] = [random(), random(), random(), random()];
    await this.prisma.oidcFlow.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.keep(cookie, s, { button: button || null, next: safeNext(next), state, nonce, verifier, ...more });
    const url = new URL(doc.authorization_endpoint);
    for (const [k, v] of Object.entries({
      response_type: 'code',
      client_id: s.clientId,
      redirect_uri: oidcCallbackUrl(),
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      ...(button ? { kc_idp_hint: button } : {}),
      ...(typeof hint === 'string' && hint && hint.length <= 254 ? { login_hint: hint } : {}),
      ...(again ? { prompt: 'login' } : {}),
    }))
      url.searchParams.set(k, v);
    return { url: url.toString(), cookie };
  }

  /**
   * The browser is back. Ends signed in, or with a cookie for the page that asks for the password. `signedIn` is the
   * member this browser is signed in as now.
   */
  async complete(
    query: Record<string, unknown>,
    cookie: string | undefined,
    signedIn: string | undefined,
  ): Promise<SignedIn | { cookie: string }> {
    const flow = cookie ? await this.prisma.oidcFlow.findUnique({ where: { id: sha256(cookie) } }) : null;
    // Taken in one step, so an answer can never be used twice.
    const taken = flow && (await this.prisma.oidcFlow.deleteMany({ where: { id: flow.id, state: { not: null } } })).count === 1;
    if (!taken || flow.expiresAt < new Date() || query.state !== flow.state) throw new SsoError(TOO_LATE);
    const who: Who = { email: null, button: flow.button };
    return this.noting(who, async () => {
      const s = await this.settingsOf(flow);
      const person = await this.identify(s, flow, query);
      who.email = person.email;
      if (flow.userId) return this.linkOwn(flow.userId, signedIn, person, flow.next, who);
      const linked = await this.identities.linked(person);
      if (linked) return this.finish(linked, flow.next, who, person);
      if (flow.resetHash) return this.linkInvited(flow.resetHash, person, flow.next, who);
      const known = await this.prisma.user.findUnique({ where: { email: person.email } });
      if (!known) throw new NoAccessError();
      await this.identities.assertMember(known);
      const ticket = random();
      await this.keep(ticket, s, { button: flow.button, next: flow.next, ...person });
      return { cookie: ticket };
    });
  }

  /** What the page that asks for the password shows. */
  async pending(cookie: string | undefined) {
    return { email: (await this.person(cookie)).email };
  }

  /** The person has an account: its password, once, links the two. */
  async link(cookie: string | undefined, password: string): Promise<SignedIn> {
    const person = await this.person(cookie);
    const user = await this.accounts.checkPassword(person.email, password);
    await this.identities.assertMember(user);
    await this.identities.link(person, user.id);
    await this.prisma.oidcFlow.deleteMany({ where: { id: person.id } });
    await this.noteLink(user, person, 'password');
    return this.finish(user, person.next, person, person);
  }

  private async linkOwn(userId: string, signedIn: string | undefined, person: Person, next: string, who: Who) {
    if (signedIn !== userId) throw new SsoError('You were signed out meanwhile. Sign in and link your account again.');
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await this.identities.assertMember(user);
    await this.identities.link(person, user.id);
    await this.noteLink(user, person, 'profile');
    return this.finish(user, next, who, person);
  }

  /** The link came by email, so it proves the address as a password would. It is used up, and any older password ends. */
  private async linkInvited(resetHash: string, person: Person, next: string, who: Who) {
    const { row, user } = await this.resets.check({ tokenHash: resetHash });
    if (user.email !== person.email)
      throw new SsoError(
        'This invitation is for another email address. Use the Sampledge account with that address, or choose a password.',
      );
    await this.identities.assertMember(user);
    const madeUpHash = await madeUpPassword();
    let after = new Date();
    await this.identities.link(person, user.id, async (tx) => {
      after = await this.resets.use(tx, row, madeUpHash);
      return { madeUpHash };
    });
    await this.noteLink(user, person, 'invitation');
    return { ...(await this.finish(user, next, who, person)), after };
  }

  // ---- Signing out ----------------------------------------------------------------------------

  /** Where the browser goes to sign out of the Sampledge account as well, for a session that came from there. */
  async signOutUrl(jti: string): Promise<string | null> {
    try {
      const session = await this.identities.takeSession(jti);
      const s = session && (await this.oidc.live());
      if (!s || s.issuer !== session.issuer) return null;
      // When the server does not answer, signing out of SampCode has still worked.
      const doc = await Promise.race([this.oidc.discover(s), new Promise<null>((r) => setTimeout(r, SIGN_OUT_MS, null).unref())]);
      if (!doc?.end_session_endpoint) return null;
      const url = new URL(doc.end_session_endpoint);
      url.searchParams.set('id_token_hint', session.idToken);
      url.searchParams.set('client_id', s.clientId);
      url.searchParams.set('post_logout_redirect_uri', `${config().STUDIO_URL.replace(/\/$/, '')}/login`);
      return url.toString();
    } catch (e) {
      this.log.warn(`Could not sign out at the OIDC server: ${(e as Error).message}`);
      return null;
    }
  }

  /** Back-channel logout: the server says that a session, or every session of a person, has ended. */
  async endedThere(token: unknown) {
    const s = await this.oidc.live();
    if (!s || typeof token !== 'string') throw new SsoError('Nothing to sign out');
    // Together at most two minutes old.
    const t = await this.verify(s, token, { requiredClaims: ['iat', 'jti'], maxTokenAge: 90, clockTolerance: 30 });
    const events = t.events as Record<string, unknown> | undefined;
    const sid = typeof t.sid === 'string' && t.sid ? t.sid : undefined;
    if (typeof events?.[LOGOUT_EVENT] !== 'object' || 'nonce' in t || !(t.sub || sid)) throw new SsoError('This is not a sign-out message');
    await this.identities.endSessions(s.issuer, { sid, subject: t.sub }, t.jti!);
  }

  // ---- Checks ---------------------------------------------------------------------------------

  private async verify(s: PlatformOidc, token: string, options: JWTVerifyOptions) {
    const doc = await this.oidc.discover(s);
    let keys = this.keySets.get(doc.jwks_uri);
    if (!keys) {
      keys = createRemoteJWKSet(new URL(doc.jwks_uri), {
        // The same protection against private addresses as every other call.
        [customFetch]: (url, init) =>
          this.oidc.fetch(url, { method: init.method, headers: [...init.headers.entries()] }) as unknown as Promise<Response>,
      });
      this.keySets.set(doc.jwks_uri, keys);
    }
    const checks = { issuer: s.issuer, audience: s.clientId, algorithms: ['RS256', 'PS256', 'ES256'], ...options };
    const { payload } = await jwtVerify(token, keys, checks).catch((e: Error) => {
      this.log.warn(`Token rejected: ${e.message}`);
      throw new SsoError('The answer of the OIDC server could not be verified.');
    });
    return payload;
  }

  /** Every check of the server's answer. Nothing about the person is believed before all of them have passed. */
  private async identify(s: PlatformOidc, flow: OidcFlow, query: Record<string, unknown>): Promise<Person> {
    if (query.error || typeof query.code !== 'string' || !query.code) throw new SsoError('The sign-in was cancelled.');
    if (query.iss !== undefined && query.iss !== s.issuer) throw new SsoError('The answer came from a different server. Try again.');
    const { idToken, error } = await this.oidc.exchange(s, await this.oidc.discover(s), query.code, flow.verifier!);
    if (!idToken) {
      this.log.warn(`Token exchange failed: ${error?.slice(0, 60)}`);
      throw new SsoError('The OIDC server did not confirm the sign-in. Try again.');
    }
    const payload = await this.verify(s, idToken, { requiredClaims: ['exp', 'sub'], clockTolerance: 30 });
    if (payload.nonce !== flow.nonce || !payload.sub || (payload.azp !== undefined && payload.azp !== s.clientId))
      throw new SsoError('The answer of the OIDC server could not be verified.');
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!email) throw new SsoError('The OIDC server did not share your email address.');
    if (payload.email_verified !== true) throw new SsoError('Your email address is not confirmed yet. Confirm it with the provider first.');
    return {
      issuer: s.issuer,
      subject: payload.sub,
      sid: typeof payload.sid === 'string' ? payload.sid : null,
      idTokenSealed: this.secrets.seal(idToken),
      email,
      name: typeof payload.name === 'string' ? payload.name.trim().slice(0, 120) : '',
    };
  }

  private async person(cookie: string | undefined) {
    const flow = cookie ? await this.prisma.oidcFlow.findUnique({ where: { id: sha256(cookie) } }) : null;
    if (!flow?.subject || flow.expiresAt < new Date()) throw new SsoError(TOO_LATE);
    await this.settingsOf(flow);
    return flow as OidcFlow & Person;
  }

  /** The settings, if they are still on and still the ones this sign-in started with. */
  private async settingsOf(flow: OidcFlow) {
    const s = await this.oidc.live();
    if (!s || s.issuer !== flow.issuer || s.clientId !== flow.clientId) throw new SsoError(OFF);
    return s;
  }

  private async finish(user: User, next: string, who: Who, session: IdentitySession): Promise<SignedIn> {
    // Read again: the account may have been suspended while the person was away.
    const now = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    await this.identities.assertMember(now);
    if (await this.identities.isBlocked(session)) throw new SsoError(IDENTITY_BLOCKED);
    await this.audit.record(now, 'auth.sso_login', 'user', now.id, { issuer: session.issuer, through: 'platform' });
    await this.oidc.note('signed-in', who);
    return { user: now, next, session };
  }

  private noteLink(user: User, { issuer }: Person, how: 'password' | 'profile' | 'invitation') {
    return this.audit.record(user, 'auth.oidc_linked', 'user', user.id, { issuer, how });
  }

  private keep(
    cookie: string,
    { issuer, clientId }: PlatformOidc,
    data: Omit<Prisma.OidcFlowCreateInput, 'id' | 'issuer' | 'clientId' | 'expiresAt'>,
  ) {
    const expiresAt = new Date(Date.now() + OIDC_FLOW_MS);
    return this.prisma.oidcFlow.create({ data: { ...data, id: sha256(cookie), issuer, clientId, expiresAt } });
  }

  /** Runs one step and lists it under the recent sign-ins when it is refused. */
  private async noting<T>(who: Who, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      const why = e instanceof SsoError || e instanceof HttpException ? e.message : 'The sign-in did not work.';
      await this.oidc.note('refused', who, why);
      throw e;
    }
  }
}
