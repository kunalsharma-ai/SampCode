import type { Router } from 'express';
import type { RouteKit } from '../http/routes';
import type { AuthUser } from '../auth/auth.types';
import { ForbiddenException } from '../http/errors';
import { type EmailSettingsService } from './email-settings.service';

/** Settings > Email (ADR 0074). Organization admins only; the SMTP password is never sent back. */
export class EmailSettingsController {
  constructor(private readonly email: EmailSettingsService) {}

  /** Mail server credentials are managed by a signed-in admin, never with an API key (like API keys). */
  private static human(user: AuthUser): AuthUser {
    if (user.apiKeyId) throw new ForbiddenException('API keys cannot change email settings. Sign in to the studio.');
    return user;
  }

  get(user: AuthUser) {
    return this.email.get(EmailSettingsController.human(user));
  }
  save(user: AuthUser, body: unknown) {
    return this.email.save(EmailSettingsController.human(user), body);
  }
  resetServer(user: AuthUser) {
    return this.email.resetServer(EmailSettingsController.human(user));
  }
  test(user: AuthUser) {
    return this.email.testConnection(EmailSettingsController.human(user));
  }
  sendTest(user: AuthUser, body: unknown) {
    return this.email.sendTest(EmailSettingsController.human(user), body);
  }
  messages(user: AuthUser) {
    return this.email.messages(EmailSettingsController.human(user));
  }
  resend(user: AuthUser, id: string) {
    return this.email.resend(EmailSettingsController.human(user), id);
  }
}

// A test connects to an outside server: a few per minute is plenty.
const TEST_THROTTLE = { limit: 10, ttl: 60_000 };

/** Express routes of EmailSettingsController (mounted by src/http/app.ts). */
export function emailSettingsControllerRoutes(r: Router, c: EmailSettingsController, kit: RouteKit) {
  const route = (
    handler: string,
    method: 'get' | 'put' | 'post' | 'delete',
    extra: { throttle?: typeof TEST_THROTTLE; status?: number } = {},
  ) => ({ controller: 'EmailSettingsController', handler, method, roles: ['ADMIN' as const], ...extra });
  r.get('/api/email-settings', ...kit.route(route('get', 'get'), (req) => c.get(req.user as AuthUser)));
  r.put('/api/email-settings', ...kit.route(route('save', 'put'), (req) => c.save(req.user as AuthUser, req.body)));
  r.delete('/api/email-settings/server', ...kit.route(route('resetServer', 'delete'), (req) => c.resetServer(req.user as AuthUser)));
  r.post(
    '/api/email-settings/test',
    ...kit.route(route('test', 'post', { throttle: TEST_THROTTLE, status: 200 }), (req) => c.test(req.user as AuthUser)),
  );
  r.post(
    '/api/email-settings/send-test',
    ...kit.route(route('sendTest', 'post', { throttle: TEST_THROTTLE, status: 200 }), (req) => c.sendTest(req.user as AuthUser, req.body)),
  );
  r.get('/api/email-settings/messages', ...kit.route(route('messages', 'get'), (req) => c.messages(req.user as AuthUser)));
  r.post(
    '/api/email-settings/messages/:id/resend',
    ...kit.route(route('resend', 'post', { status: 200 }), (req) => c.resend(req.user as AuthUser, req.params.id as string)),
  );
}
