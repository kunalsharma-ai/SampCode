import type { Router } from 'express';
import { z } from 'zod';
import type { ConsoleAuthService } from '../console/console-auth.service';
import { parseBody } from '../common/validation';
import type { MasterCommandService } from './master-command.service';
import type { RouteKit } from '../http/routes';
import { emailSaveSchema, emailTestSchema, type PlatformEmailService } from '../platform/platform-email.service';
import type { TrialOfferService } from '../platform/trial-offer.service';
import type { IdentityService } from '../auth/identity.service';
import type { PlanOfferService } from '../plans/plan-offer.service';
import type { ControlsService } from '../platform/controls.service';
import type { PlatformOidcService } from '../platform/platform-oidc.service';
import {
  CONNECTION_SCOPE,
  CONTROLS_READ,
  CONTROLS_WRITE,
  EMAIL_READ,
  EMAIL_WRITE,
  LAUNCH_SCOPE,
  LISTS,
  manifest,
  OIDC_READ,
  OIDC_WRITE,
  PLANS_READ,
  PLANS_WRITE,
  STATS_SCOPE,
  TRIAL,
  IDENTITY_READ,
  IDENTITY_WRITE,
} from './manifest';
import {
  controlChangeSchema,
  identityFindSchema,
  identityStateSchema,
  launchRequestSchema,
  oidcSaveSchema,
  plansSaveSchema,
  trialSaveSchema,
  trialStartSchema,
} from './contract';
import type { MasterGuard, MasterRequest } from './master.guard';
import type { MasterService } from './master.service';

const listQuery = z.object({
  q: z.string().trim().max(200).optional(),
  parent: z.string().max(200).optional(),
  after: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

/**
 * The connection to the Master Samp Console (docs/handbook/MASTER_CONSOLE.md). Off unless MASTER_CONSOLE_KEYS is set. `public` to the studio's sign-in check only: MasterGuard checks the signature of every request.
 */
export function masterRoutes(
  r: Router,
  guard: MasterGuard,
  svc: MasterService,
  commands: MasterCommandService,
  email: PlatformEmailService,
  trial: TrialOfferService,
  plans: PlanOfferService,
  oidc: PlatformOidcService,
  identity: IdentityService,
  consoleAuth: ConsoleAuthService,
  controls: ControlsService,
  kit: RouteKit,
) {
  const on = (method: 'get' | 'post', path: string, scope: string | null, run: (req: MasterRequest) => unknown) =>
    r[method](
      `/api/master/v1/${path}`,
      ...kit.route(
        {
          controller: 'MasterController',
          handler: `${method} ${path}`,
          method,
          status: 200,
          public: true,
          guards: [guard.needs(scope)],
          headers: [['Cache-Control', 'no-store']],
        },
        (req) => run(req as MasterRequest),
      ),
    );
  const get = (path: string, scope: string, run: (query: unknown) => unknown) => on('get', path, scope, (req) => run(req.query));
  get('manifest', CONNECTION_SCOPE, () => manifest());
  get('health', CONNECTION_SCOPE, () => svc.health());
  get('stats', STATS_SCOPE, () => svc.stats());
  for (const l of LISTS) {
    get(l.resource, l.scope, (query) => svc.list(l.resource, parseBody(listQuery, query)));
    if (l.details) on('get', `${l.resource}/:id`, l.scope, (req) => svc.detail(l.resource, String(req.params.id)));
  }
  on('post', 'commands', null, async (req) => commands.handle(await svc.actor(req.masterClaims!), req.masterClaims!.scope, req.body));

  on('post', 'launch', LAUNCH_SCOPE, async (req) =>
    consoleAuth.launch(await svc.actor(req.masterClaims!), parseBody(launchRequestSchema, req.body).admin),
  );

  get('email', EMAIL_READ, () => email.status());
  on('post', 'email', EMAIL_WRITE, async (req) => email.save(await svc.actor(req.masterClaims!), parseBody(emailSaveSchema, req.body)));
  on('post', 'email/test', EMAIL_WRITE, async (req) =>
    email.test(await svc.actor(req.masterClaims!), parseBody(emailTestSchema, req.body).to),
  );

  get('controls', CONTROLS_READ, () => controls.status());
  on('post', 'controls', CONTROLS_WRITE, async (req) =>
    controls.save(await svc.actor(req.masterClaims!), parseBody(controlChangeSchema, req.body)),
  );

  get('trial', TRIAL.readScope, () => trial.status());
  on('post', 'trial', TRIAL.writeScope, async (req) =>
    trial.save(await svc.actor(req.masterClaims!), parseBody(trialSaveSchema, req.body)),
  );
  on('post', 'trial/start', TRIAL.startScope, async (req) =>
    commands.startTrial(await svc.actor(req.masterClaims!), parseBody(trialStartSchema, req.body)),
  );

  get('plan-catalogue', PLANS_READ, () => plans.status());
  on('post', 'plan-catalogue', PLANS_WRITE, async (req) =>
    plans.save(await svc.actor(req.masterClaims!), parseBody(plansSaveSchema, req.body)),
  );

  get('oidc', OIDC_READ, () => oidc.status());
  on('post', 'oidc', OIDC_WRITE, async (req) => oidc.save(await svc.actor(req.masterClaims!), parseBody(oidcSaveSchema, req.body)));
  on('post', 'oidc/test', OIDC_WRITE, async (req) => oidc.test(await svc.actor(req.masterClaims!)));

  on('post', 'identity/find', IDENTITY_READ, (req) => identity.find(parseBody(identityFindSchema, req.body)));
  on('post', 'identity/state', IDENTITY_WRITE, async (req) =>
    identity.setState(await svc.actor(req.masterClaims!), parseBody(identityStateSchema, req.body)),
  );
}
