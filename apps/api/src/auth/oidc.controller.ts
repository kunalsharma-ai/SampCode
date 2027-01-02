import type { Request, Response, Router } from 'express';
import { z } from 'zod';
import { type PrismaService } from '../common/prisma.service';
import { parseBody } from '../common/validation';
import { config } from '../config';
import { BadRequestException, HttpException } from '../http/errors';
import { type JwtService } from '../http/jwt';
import { Logger } from '../http/logger';
import { assertLoginOpen, isOn } from '../platform/controls';
import { type ControlsService } from '../platform/controls.service';
import type { RouteKit } from '../http/routes';
import { verifySession } from './auth.guard';
import { AUTH_COOKIE, type AuthUser } from './auth.types';
import { assertCurrentPassword } from './confirm-password';
import { ALL_ROLES } from './decorators';
import { type IdentityService, NoAccessError } from './identity.service';
import { OIDC_FLOW_MS, type OidcSignInService, type SignedIn } from './oidc-sign-in.service';
import { issueSession, newSessionId } from './session';
import { SsoError } from './sso-error';

const COOKIE = 'zapx_oidc';
const cookieOptions = () => ({ httpOnly: true, sameSite: 'lax' as const, secure: config().COOKIE_SECURE, path: '/api/auth/oidc' });
const cookieOf = (req: Request) => (req.cookies as Record<string, string> | undefined)?.[COOKIE];
const passwordSchema = z.object({ password: z.string().min(1).max(200) });
const invitationSchema = z.object({ token: z.string().min(20).max(200) });

/** Signing in with a Sampledge account (ADR 0107). Settings: PlatformOidcService. */
export class OidcController {
  private readonly log = new Logger('OIDC');

  constructor(
    private readonly signIn: OidcSignInService,
    private readonly identities: IdentityService,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly controls: ControlsService,
  ) {}

  options() {
    return this.signIn.options();
  }

  /** The button on the sign-in page leads here, and so does "Open" on the Sampledge website. From here to the OIDC server. */
  async start(req: Request, res: Response) {
    const q = req.query;
    await this.orBack(res, async () => {
      assertLoginOpen();
      const button = typeof q.button === 'string' ? q.button : undefined;
      const started = await this.signIn.start({ button, next: q.return ?? q.next, hint: q.login_hint, again: q.again === '1' });
      res.redirect(302, this.leave(res, started));
    });
  }

  async callback(req: Request, res: Response) {
    await this.orBack(res, async () => {
      const cookie = cookieOf(req);
      res.clearCookie(COOKIE, cookieOptions());
      const token = (req.cookies as Record<string, string> | undefined)?.[AUTH_COOKIE];
      const signedIn = token ? (await verifySession(this.jwt, token))?.sub : undefined;
      const r = await this.signIn.complete(req.query, cookie, signedIn);
      if ('user' in r) {
        // Linking an account from the profile page goes on while signing in is off; the present session stays.
        if (isOn('login') || r.user.id !== signedIn) await this.openSession(res, r);
        return res.redirect(302, r.next);
      }
      res.cookie(COOKIE, r.cookie, { ...cookieOptions(), maxAge: OIDC_FLOW_MS });
      res.redirect(302, '/login/finish');
    });
  }

  pending(req: Request) {
    return this.asAnswer(() => this.signIn.pending(cookieOf(req)));
  }

  link(req: Request, res: Response) {
    const { password } = parseBody(passwordSchema, req.body);
    assertLoginOpen();
    return this.asAnswer(async () => {
      const r = await this.signIn.link(cookieOf(req), password);
      res.clearCookie(COOKIE, cookieOptions());
      await this.openSession(res, r);
      return { next: r.next };
    });
  }

  /** From an invitation: the Sampledge account instead of a password. */
  invitation(req: Request, res: Response) {
    const { token } = parseBody(invitationSchema, req.body);
    assertLoginOpen();
    return this.asAnswer(async () => ({ url: this.leave(res, await this.signIn.startWithLink(token)) }));
  }

  mine(user: AuthUser) {
    return this.identities.mine(user);
  }

  /** Needs the password, so that a session left open cannot give someone else a way in for good. */
  connect(user: AuthUser, req: Request, res: Response) {
    return this.asAnswer(async () => {
      await assertCurrentPassword(this.prisma, user, parseBody(passwordSchema, req.body).password, 'Linking a Sampledge account');
      const member = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      return { url: this.leave(res, await this.signIn.connect(member)) };
    });
  }

  disconnect(user: AuthUser, body: unknown) {
    return this.identities.unlink(user, parseBody(passwordSchema.partial(), body).password);
  }

  /** Called by the OIDC server itself, without a browser: the signed message is the only proof. */
  async signedOut(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await this.signIn.endedThere((req.body as { logout_token?: unknown }).logout_token);
      res.status(200).end();
    } catch (e) {
      const known = e instanceof SsoError || e instanceof HttpException;
      if (!known) this.log.error(`Back-channel logout failed: ${(e as Error).message}`);
      res.status(known ? 400 : 500).json({ error: known ? 'invalid_request' : 'server_error' });
    }
  }

  private leave(res: Response, { url, cookie }: { url: string; cookie: string }) {
    res.cookie(COOKIE, cookie, { ...cookieOptions(), maxAge: OIDC_FLOW_MS });
    return url;
  }

  /** Noted first, so that a sign-out there can never miss the session. */
  private async openSession(res: Response, { user, session, after }: SignedIn) {
    await this.controls.assertMaySignIn(user);
    const jti = newSessionId();
    await this.identities.noteSession(jti, user.id, session);
    await issueSession(this.jwt, res, user, after, jti);
  }

  private async asAnswer<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      throw e instanceof SsoError ? new BadRequestException(e.message) : e;
    }
  }

  /** A browser navigation ends on a page either way; what went wrong is shown on the sign-in page. */
  private async orBack(res: Response, run: () => Promise<unknown>) {
    try {
      await run();
    } catch (e) {
      if (e instanceof NoAccessError) return res.redirect(302, '/login/no-access');
      const known = e instanceof SsoError || e instanceof HttpException;
      if (!known) this.log.error(`Sign-in failed: ${(e as Error).message}`);
      res.redirect(302, `/login?sso_error=${encodeURIComponent(known ? (e as Error).message : 'The sign-in did not work. Try again.')}`);
    }
  }
}

/** Express routes of OidcController (mounted by src/http/app.ts). */
export function oidcControllerRoutes(r: Router, c: OidcController, kit: RouteKit) {
  const open = (handler: string, method: 'get' | 'post', limit: number | (() => number), raw = false) => ({
    controller: 'OidcController',
    handler,
    method,
    status: 200,
    public: true,
    raw,
    throttle: { limit, ttl: 60_000 },
    headers: [['Cache-Control', 'no-store']] as Array<[string, string]>,
  });
  r.get('/api/auth/oidc/options', ...kit.route(open('options', 'get', 120), () => c.options()));
  r.get('/api/auth/oidc/start', ...kit.route(open('start', 'get', 30, true), (req, res) => c.start(req, res)));
  r.get('/api/auth/oidc/callback', ...kit.route(open('callback', 'get', 30, true), (req, res) => c.callback(req, res)));
  r.get('/api/auth/oidc/pending', ...kit.route(open('pending', 'get', 60), (req) => c.pending(req)));
  const signIns = () => config().LOGIN_RATE_PER_MINUTE;
  r.post('/api/auth/oidc/link', ...kit.route(open('link', 'post', signIns), (req, res) => c.link(req, res)));
  r.post('/api/auth/oidc/invitation', ...kit.route(open('invitation', 'post', 10), (req, res) => c.invitation(req, res)));
  r.post('/api/auth/oidc/backchannel-logout', ...kit.route(open('signedOut', 'post', 600, true), (req, res) => c.signedOut(req, res)));
  const own = (handler: string, method: 'get' | 'post', limit: number | (() => number)) => ({
    ...open(handler, method, limit),
    public: false,
    roles: [...ALL_ROLES],
  });
  r.get('/api/auth/oidc/account', ...kit.route(own('mine', 'get', 120), (req) => c.mine(req.user as AuthUser)));
  r.post('/api/auth/oidc/connect', ...kit.route(own('connect', 'post', signIns), (req, res) => c.connect(req.user as AuthUser, req, res)));
  r.post(
    '/api/auth/oidc/disconnect',
    ...kit.route(own('disconnect', 'post', signIns), (req) => c.disconnect(req.user as AuthUser, req.body)),
  );
}
