/**
 * Routes of the SampCode Console (ADR 0106), under /api/console. They are `public` to the studio's sign-in check only:
 * ConsoleAuthService.needs() checks the Console session and the permission of every route that is not part of signing in.
 * The work is done by the same controllers as the super admin pages, so both show and change the same data.
 */
import type { Response, Router } from 'express';
import type { ConsoleAdmin } from '@zapx/db';
import type { AuthUser } from '../auth/auth.types';
import { parseBody } from '../common/validation';
import { config } from '../config';
import type { ApiRequest, RouteKit, RouteOptions } from '../http/routes';
import type { MasterGuard } from '../master/master.guard';
import type { ClientInvitationService } from '../platform/client-invitation.service';
import type { PlatformIntegrationsController } from '../platform/integrations.controller';
import { emailSaveSchema, emailSwitchSchema, emailTestSchema, type PlatformEmailService } from '../platform/platform-email.service';
import { oidcSaveSchema } from '../master/contract';
import type { PlatformOidcService } from '../platform/platform-oidc.service';
import { FEATURES } from '../super-admin/features';
import type { SuperAdminController } from '../super-admin/super-admin.controller';
import { orgPatchSchema } from '../super-admin/super-admin.schemas';
import type { SupportController } from '../support/support.controller';
import type { WebsiteSeoService } from '../website/website-seo';
import type { ConsoleAuthService, ConsoleRequest } from './console-auth.service';
import type { ConsoleNeed } from './console-permissions';
import type { ConsoleService } from './console.service';

interface Parts {
  auth: ConsoleAuthService;
  console: ConsoleService;
  admin: SuperAdminController;
  integrations: PlatformIntegrationsController;
  support: SupportController;
  website: WebsiteSeoService;
  email: PlatformEmailService;
  oidc: PlatformOidcService;
  invitations: ClientInvitationService;
  master: MasterGuard;
}

const SIGN_IN = { limit: () => config().LOGIN_RATE_PER_MINUTE, ttl: 60_000 };

export function consoleRoutes(r: Router, p: Parts, kit: RouteKit) {
  const { auth, console: svc, admin, integrations } = p;
  type Run = (req: ApiRequest, me: ConsoleAdmin, res: Response) => unknown;
  const add = (method: RouteOptions['method'], path: string, need: ConsoleNeed | null, run: Run, extra: Partial<RouteOptions> = {}) =>
    r[method](
      `/api/console/${path}`,
      ...kit.route(
        {
          controller: 'ConsoleController',
          handler: `${method} ${path}`,
          method,
          public: true,
          status: 200,
          guards: need ? [auth.needs(need)] : [],
          headers: [['Cache-Control', 'no-store']],
          ...extra,
        },
        (req, res) => run(req, (req as ConsoleRequest).consoleAdmin!, res),
      ),
    );
  const user = (req: ApiRequest) => req.user as AuthUser;
  const q = (v: unknown) => (typeof v === 'string' ? v : undefined);

  // Set-up by a studio super admin: the controller name makes the studio's own guard ask for one.
  r.post(
    '/api/super/console',
    ...kit.route({ controller: 'SuperAdminController', handler: 'initialiseConsole', method: 'post' }, (req) =>
      auth.initialise(user(req), req.body),
    ),
  );

  // Signing in, and my account
  add('get', 'status', null, () => auth.status());
  add('post', 'login', null, (req, _me, res) => auth.login(req.body, req, res), { throttle: SIGN_IN });
  add('post', 'welcome', null, (req) => auth.accept(req.body), { throttle: SIGN_IN });
  add('post', 'open', null, (req, _me, res) => auth.open(req.body, req, res), { status: 204, throttle: SIGN_IN });
  add('get', 'me', 'signed-in', (req, me) => auth.me(me, (req as ConsoleRequest).fromMaster));
  add('post', 'logout', 'signed-in', (req, _me, res) => auth.logout(req, res), { status: 204 });
  add('post', 'me/password', 'signed-in', (req, me, res) => auth.changePassword(me, req.body, req, res), {
    status: 204,
    throttle: SIGN_IN,
  });
  add('post', 'me/two-step', 'signed-in', (req, me) => auth.startTwoStep(me, req.body), { throttle: SIGN_IN });
  add('post', 'me/two-step/confirm', 'signed-in', (req, me) => auth.confirmTwoStep(me, req.body), { status: 204, throttle: SIGN_IN });
  add('post', 'me/two-step/off', 'signed-in', (req, me) => auth.stopTwoStep(me, req.body), { status: 204, throttle: SIGN_IN });

  // Console administrators and security
  add('get', 'admins', 'owner', () => auth.admins());
  add('get', 'admins/super', 'owner', () => auth.superAdmins());
  add('post', 'admins', 'owner', (req, me) => auth.addAdmin(me, req.body), { status: 201 });
  add('patch', 'admins/:id', 'owner', (req, me) => auth.updateAdmin(me, req.params.id, req.body));
  add('post', 'admins/:id/setup-link', 'owner', (req, me) => auth.newLink(me, req.params.id));
  add('post', 'admins/:id/two-step-reset', 'owner', (req, me) => auth.resetTwoStep(me, req.params.id), { status: 204 });
  add('get', 'security', 'owner', () => auth.security());
  add('put', 'security', 'owner', (req, me) => auth.saveSecurity(me, req.body));

  // Overview, health and billing
  add('get', 'overview', 'clients.view', () => admin.overview());
  add('get', 'features', 'clients.view', () =>
    FEATURES.map(({ key, label, group, description, surfaces }) => ({ key, label, group, description, surfaces })),
  );
  add('get', 'billing', 'plans.view', () => svc.billingOverview());
  add('get', 'health', 'settings.view', async () => ({ ...(await svc.health()), master: p.master.status() }));

  // Plans (the list is also needed to show and change a client)
  add('get', 'plans', 'clients.view', () => admin.plans());
  add('post', 'plans', 'plans.manage', (req) => admin.createPlan(user(req), req.body), { status: 201 });
  add('put', 'plans/:code', 'plans.manage', (req) => admin.updatePlan(user(req), req.params.code, req.body));
  add('delete', 'plans/:code', 'plans.manage', (req) => admin.deletePlan(user(req), req.params.code), { status: 204 });

  // Clients
  add('get', 'organizations', 'clients.view', (req) => admin.organizations(q(req.query.q), q(req.query.status)));
  add('post', 'organizations', 'clients.manage', (req) => admin.createOrganization(user(req), req.body), { status: 201 });
  add('get', 'organizations/:id', 'clients.view', (req) => admin.organization(req.params.id));
  add('post', 'organizations/:id/preview', 'clients.manage', (req) => svc.preview(req.params.id, parseBody(orgPatchSchema, req.body)));
  add('patch', 'organizations/:id', 'clients.manage', (req) =>
    svc.updateOrganization(user(req), req.params.id, parseBody(orgPatchSchema, req.body)),
  );
  add('put', 'organizations/:id/features', 'clients.manage', (req) => admin.setFeatures(user(req), req.params.id, req.body));
  add('patch', 'organizations/:id/features', 'clients.manage', (req) => admin.setFeature(user(req), req.params.id, req.body));
  add('post', 'organizations/:id/suspend', 'clients.manage', (req) => admin.suspend(user(req), req.params.id, req.body), { status: 204 });
  add('post', 'organizations/:id/reactivate', 'clients.manage', (req) => admin.reactivate(user(req), req.params.id), { status: 204 });
  add(
    'post',
    'organizations/:id/members',
    'users.manage',
    async (req, me) => {
      await svc.mayChangeMembers(me, req.params.id);
      return admin.createMember(user(req), req.params.id, req.body);
    },
    { status: 201 },
  );

  add('post', 'organizations/:id/invite', 'clients.manage', (req) => p.invitations.resend(user(req), req.params.id));

  // Users
  add('get', 'users', 'users.view', (req) => admin.users(q(req.query.q), q(req.query.tenantId)));
  const member = (method: 'patch' | 'post', path: string, run: (req: ApiRequest) => unknown) =>
    add(method, path, 'users.manage', async (req, me) => {
      await svc.mayChangeMember(me, req.params.id);
      return run(req);
    });
  member('patch', 'users/:id', (req) => admin.updateUser(user(req), req.params.id, req.body));
  member('post', 'users/:id/credentials', (req) => admin.credentials(user(req), req.params.id));
  member('post', 'users/:id/password-reset', (req) => admin.resetLink(user(req), req.params.id));

  // Support
  const inbox = p.support.support;
  add('get', 'support/inbox/chats', 'support.view', (req) => inbox.inboxChats(user(req)));
  add('get', 'support/inbox/chats/:id', 'support.view', (req) => inbox.inboxChat(user(req), req.params.id));
  add('post', 'support/inbox/chats/:id/messages', 'support.manage', (req) => inbox.reply(user(req), req.params.id, req.body));
  add('patch', 'support/inbox/chats/:id', 'support.manage', (req) => inbox.setChatStatus(user(req), req.params.id, req.body));
  add('get', 'support/inbox/tickets', 'support.view', (req) => inbox.inboxTickets(user(req)));
  add('patch', 'support/inbox/tickets/:id', 'support.manage', (req) => inbox.setTicketStatus(user(req), req.params.id, req.body));
  add('post', 'support/inbox/tickets/:id/resend', 'support.manage', (req) => inbox.resendTicket(user(req), req.params.id));
  add(
    'get',
    'support/tickets/:id/files/:fileId',
    'support.view',
    (req, _me, res) => p.support.download(user(req), req.params.id, req.params.fileId, req, res),
    { raw: true },
  );

  // Activity
  add('get', 'activity', 'audit.view', (req) => admin.activity(req.query));

  // Account email: the same settings the Master Console sees
  add('get', 'email', 'settings.view', () => p.email.status());
  add('post', 'email', 'settings.manage', (req) => p.email.save(user(req), parseBody(emailSaveSchema, req.body)));
  add('put', 'email/automatic', 'settings.manage', async (req) => {
    await p.email.switch(user(req), parseBody(emailSwitchSchema, req.body).automatic);
    return p.email.status();
  });
  add('post', 'email/test', 'settings.manage', (req) => p.email.test(user(req), parseBody(emailTestSchema, req.body).to), {
    throttle: { limit: 10, ttl: 60_000 },
  });

  // Sign-in through the company's OIDC server: the same settings the Master Console sees
  add('get', 'oidc', 'settings.view', () => p.oidc.status());
  add('post', 'oidc', 'settings.manage', (req) => p.oidc.save(user(req), parseBody(oidcSaveSchema, req.body)));
  add('post', 'oidc/test', 'settings.manage', (req) => p.oidc.test(user(req)), { throttle: { limit: 10, ttl: 60_000 } });

  // Integrations, website and automation
  add('get', 'integrations', 'settings.view', (req) => admin.integrations(user(req)));
  add('get', 'platform/integrations', 'settings.view', (req) => integrations.list(user(req)));
  add('put', 'platform/integrations/:key', 'settings.manage', (req) => integrations.save(user(req), req.params.key, req.body));
  add('post', 'platform/integrations/:key/test', 'settings.manage', (req) => integrations.test(user(req), req.params.key, req.body));
  add('delete', 'platform/integrations/:key', 'settings.manage', (req) => integrations.reset(user(req), req.params.key));
  add('get', 'website-seo', 'settings.view', () => p.website.get());
  add('put', 'website-seo', 'settings.manage', (req) => p.website.save(user(req), req.body));
  add('get', 'automation/vocabulary', 'settings.view', () => admin.vocabulary());
  add('get', 'automation/rules', 'settings.view', () => admin.rules());
  add('post', 'automation/rules', 'settings.manage', (req) => admin.createRule(user(req), req.body), { status: 201 });
  add('patch', 'automation/rules/:id', 'settings.manage', (req) => admin.updateRule(user(req), req.params.id, req.body));
  add('delete', 'automation/rules/:id', 'settings.manage', (req) => admin.deleteRule(user(req), req.params.id), { status: 204 });
  add('get', 'automation/rules/:id/preview', 'settings.view', (req) => admin.preview(req.params.id));
  add('post', 'automation/run', 'settings.manage', (req) => admin.runNow(q(req.query.rule)));
  add('get', 'automation/runs', 'settings.view', (req) => admin.runs(q(req.query.rule)));
}
