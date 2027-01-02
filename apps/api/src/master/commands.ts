import type { AuthUser } from '../auth/auth.types';
import { parseBody } from '../common/validation';
import { CONSOLE_PERMISSIONS, CONSOLE_ROLES } from '../console/console-permissions';
import { ConsoleAuthService, type ConsoleActor } from '../console/console-auth.service';
import { ConsoleService } from '../console/console.service';
import { emailProvider } from '../distribution/mailer';
import { BadRequestException, NotFoundException } from '../http/errors';
import { ClientInvitationService } from '../platform/client-invitation.service';
import { PlatformAutomationService } from '../super-admin/platform-automation.service';
import {
  createOrgSchema,
  createUserSchema,
  featureChangeSchema,
  newPlanSchema,
  orgPatchSchema,
  planSchema,
  suspendSchema,
  userPatchSchema,
} from '../super-admin/super-admin.schemas';
import { FEATURES } from '../super-admin/features';
import { SuperAdminService } from '../super-admin/super-admin.service';
import { SupportService } from '../support/support.service';
import { WebsiteSeoService, type WebsiteSeo } from '../website/website-seo';
import type { CommandDefinition, CommandField, Scalar } from './contract';

type Get = <T>(token: abstract new (...args: never[]) => T) => T;
export interface CommandContext {
  get: Get;
  actor: AuthUser;
  /** The record the command acts on; empty for a command without a target. */
  id: string;
  p: Record<string, Scalar>;
}
interface Outcome {
  warnings?: string[];
  message?: string;
}
export interface Command {
  def: CommandDefinition;
  /**
   * 'undo': runs in a database transaction, which a preview undoes, so SampCode's real rules answer the preview too.
   * 'live': sends something or starts work, so it does not run in a preview.
   */
  kind: 'undo' | 'live';
  run(c: CommandContext): Promise<Outcome | void>;
}

const text = (v: Scalar | undefined) => (v === undefined || v === null ? '' : String(v));
const endOfDay = (v: Scalar | undefined) => (v ? `${text(v)}T23:59:59.000Z` : null);
const picked = (v: Scalar | undefined) => text(v).split(',').filter(Boolean);
const choices = (...v: Array<[value: string, label: string]>) => v.map(([value, label]) => ({ value, label }));

const field = (key: string, label: string, kind: CommandField['kind'] = 'text', more: Partial<CommandField> = {}): CommandField => ({
  key,
  label,
  kind,
  required: false,
  ...more,
});
const must = (key: string, label: string, kind: CommandField['kind'] = 'text', more: Partial<CommandField> = {}) =>
  field(key, label, kind, { required: true, ...more });

/** Console services that change the Console itself take an administrator; the Master Console has its own two-step rule. */
const by = (a: AuthUser): ConsoleActor => ({ id: a.id, name: a.consoleAdmin!.name, email: a.email, totpEnabledAt: new Date() });
/** Never the operator's own members: like a Console administrator who is not an owner. */
const MASTER = { role: 'MASTER' };
const needEmail = () => {
  if (!emailProvider())
    throw new BadRequestException(
      "Email is not set up, so the one-time link could not reach the person. Set up email first, or do this in SampCode's own Console, which shows the link.",
    );
};

const ROLES = choices(['ADMIN', 'Administrator'], ['PROGRAMMER', 'Programmer'], ['VIEWER', 'Viewer'], ['INTERVIEWER', 'Interviewer']);
const SUBSCRIPTION = choices(['active', 'Active'], ['trialing', 'Trial'], ['expired', 'Expired'], ['cancelled', 'Cancelled']);
const featureChoices = (surface: 'web' | 'mobile') =>
  FEATURES.filter((f) => f.surfaces.includes(surface)).map((f) => ({ value: f.key, label: f.label }));
const LIMIT_HELP = 'Empty: no limit';
const planFields = [
  must('name', 'Name', 'text', { from: 'name' }),
  field('description', 'Description', 'textarea', { from: 'description' }),
  field('price', 'Price', 'number', {
    min: 0,
    max: 1_000_000,
    from: 'priceAmount',
    help: 'Shown on the website. 0 or empty: "Contact sales".',
  }),
  field('currency', 'Currency', 'text', { from: 'currency', help: 'Three letters, such as USD' }),
  must('interval', 'Billed', 'select', { options: choices(['month', 'Monthly'], ['year', 'Yearly']), from: 'interval' }),
  field('seats', 'Team seats', 'number', { min: 0, from: 'seatsLimit', help: LIMIT_HELP }),
  field('interviewers', 'Interviewers', 'number', { min: 0, from: 'interviewersLimit', help: LIMIT_HELP }),
  field('liveSurveys', 'Live surveys', 'number', { min: 0, from: 'liveSurveysLimit', help: LIMIT_HELP }),
  field('completesPerMonth', 'Completes a month', 'number', { min: 0, from: 'completesLimit', help: LIMIT_HELP }),
  field('sso', 'Single sign-on', 'boolean', { from: 'sso' }),
  field('scim', 'SCIM provisioning', 'boolean', { from: 'scim' }),
  field('webFeatures', 'Features on the web', 'multiselect', { options: featureChoices('web'), from: 'webFeatures' }),
  field('mobileFeatures', 'Features in the mobile app', 'multiselect', { options: featureChoices('mobile'), from: 'mobileFeatures' }),
  field('active', 'Offered to new clients', 'boolean', { from: 'active' }),
];
const planBody = (p: CommandContext['p']) => ({
  name: p.name,
  description: text(p.description),
  priceCents: Math.round(Number(p.price ?? 0) * 100),
  currency: text(p.currency) || 'USD',
  interval: p.interval,
  limits: {
    seats: p.seats ?? null,
    interviewers: p.interviewers ?? null,
    liveSurveys: p.liveSurveys ?? null,
    completesPerMonth: p.completesPerMonth ?? null,
    sso: !!p.sso,
    scim: !!p.scim,
  },
  webFeatures: picked(p.webFeatures),
  mobileFeatures: picked(p.mobileFeatures),
  active: !!p.active,
});
const adminFields = [
  must('role', 'Role', 'select', {
    options: CONSOLE_ROLES.map((r) => ({ value: r, label: r.charAt(0) + r.slice(1).toLowerCase() })),
    from: 'roleKey',
  }),
  field('permissions', 'Permissions, for a custom role', 'multiselect', {
    options: CONSOLE_PERMISSIONS.map((v) => ({ value: v, label: v.replace('.', ': ') })),
    from: 'permissions',
  }),
];

const cmd = (
  kind: Command['kind'],
  def: Pick<CommandDefinition, 'type' | 'label' | 'scope' | 'target'> & Partial<CommandDefinition>,
  run: Command['run'],
): Command => ({ kind, def: { description: '', fields: [], sensitive: false, ...def }, run });

const memberCommands = (target: 'users' | 'client-members', suffix: string): Command[] => {
  const member = (
    type: string,
    label: string,
    description: string,
    run: (c: CommandContext) => Promise<unknown>,
    more: Partial<CommandDefinition> = {},
  ) =>
    cmd('undo', { type: `user.${type}${suffix}`, label, description, scope: 'users.write', target, ...more }, async (c) => {
      await c.get(ConsoleService).mayChangeMember(MASTER, c.id);
      await run(c);
    });
  const patch = (body: object) => (c: CommandContext) =>
    c.get(SuperAdminService).updateUser(c.actor, c.id, parseBody(userPatchSchema, body));
  return [
    member('disable', 'Disable', 'The member can no longer sign in. Nothing is deleted.', patch({ disabled: true }), { sensitive: true }),
    member('enable', 'Enable', 'The member can sign in again.', patch({ disabled: false })),
    member('mobile-on', 'Allow the mobile app', '', patch({ mobileAccess: true })),
    member('mobile-off', 'Block the mobile app', '', patch({ mobileAccess: false })),
    member('password-link', 'Send a password link', 'Emails the member a one-time link to choose a new password.', (c) => {
      needEmail();
      return c.get(SuperAdminService).userResetLink(c.actor, c.id);
    }),
  ];
};

/** One part of the website settings; the other parts stay as they are. */
const website = (c: CommandContext, change: (s: WebsiteSeo) => WebsiteSeo) => {
  const svc = c.get(WebsiteSeoService);
  return svc.get().then(({ settings }) => svc.save(c.actor, change(settings)));
};

/**
 * What the Master Console can change. Every command checks its input with the same schema as SampCode's own Console and
 * then calls the same service, so there is one set of rules. Left to SampCode's own Console: keys and passwords, role
 * and super admin changes (confirmed with the administrator's own password) and building automation rules.
 */
export const COMMANDS: Command[] = [
  // Clients
  cmd(
    'undo',
    {
      type: 'organisation.create',
      label: 'Add a client',
      description: 'Creates the organization and its first administrator, who gets the invitation email.',
      scope: 'clients.write',
      target: null,
      list: 'organisations',
      fields: [
        must('organization', 'Organization'),
        must('adminName', 'Contact name'),
        must('adminEmail', 'Contact email'),
        must('plan', 'Plan', 'select', { source: 'plans' }),
        must('status', 'Subscription', 'select', { options: SUBSCRIPTION }),
        field('endsOn', 'Ends on', 'date', { help: 'Empty: no end date' }),
        field('notes', 'Notes', 'textarea'),
      ],
    },
    async ({ get, actor, p }) => {
      await get(SuperAdminService).createOrganization(
        actor,
        parseBody(createOrgSchema, {
          organization: p.organization,
          adminName: p.adminName,
          adminEmail: p.adminEmail,
          plan: p.plan,
          subscriptionStatus: p.status,
          subscriptionEndsAt: endOfDay(p.endsOn),
          notes: text(p.notes),
        }),
      );
      if (emailProvider() && (await get(ClientInvitationService).enabled())) return;
      return {
        warnings: [
          "No invitation goes out, because email is not set up or the invitation is switched off. SampCode's own Console can show a link to pass on.",
        ],
      };
    },
  ),
  cmd(
    'undo',
    {
      type: 'organisation.update',
      label: 'Edit',
      scope: 'clients.write',
      target: 'organisations',
      fields: [must('name', 'Organization', 'text', { from: 'name' }), field('notes', 'Notes', 'textarea', { from: 'notes' })],
    },
    async ({ get, actor, id, p }) => {
      await get(ConsoleService).updateOrganization(actor, id, parseBody(orgPatchSchema, { name: p.name, notes: text(p.notes) }));
    },
  ),
  cmd(
    'undo',
    {
      type: 'subscription.change',
      label: 'Change subscription',
      description: 'The plan, status and end date. Refused for a client who pays through Stripe and asks for another plan.',
      scope: 'subscriptions.write',
      target: 'organisations',
      fields: [
        must('plan', 'Plan', 'select', { source: 'plans', from: 'planId' }),
        must('status', 'Subscription', 'select', { options: SUBSCRIPTION, from: 'subscription' }),
        field('endsOn', 'Ends on', 'date', { from: 'endsOnDay', help: 'Empty: no end date' }),
      ],
    },
    async ({ get, actor, id, p }) => {
      const svc = get(ConsoleService);
      const now = (await get(SuperAdminService).organization(id)).organization.subscriptionEndsAt;
      // The form carries the day only; a day that was not touched keeps its exact time.
      const sameDay = (now ? new Date(now).toISOString().slice(0, 10) : '') === text(p.endsOn);
      const patch = parseBody(orgPatchSchema, {
        plan: p.plan,
        subscriptionStatus: p.status,
        ...(sameDay ? {} : { subscriptionEndsAt: endOfDay(p.endsOn) }),
      });
      const { warnings } = await svc.preview(id, patch);
      await svc.updateOrganization(actor, id, patch);
      return { warnings };
    },
  ),
  cmd(
    'undo',
    {
      type: 'organisation.suspend',
      label: 'Suspend',
      description: "The client's members can no longer sign in, and their surveys stop. Nothing is deleted.",
      scope: 'clients.write',
      target: 'organisations',
      sensitive: true,
      fields: [must('reason', 'Reason', 'textarea')],
    },
    async ({ get, actor, id, p }) => {
      await get(SuperAdminService).suspend(actor, id, parseBody(suspendSchema, { reason: p.reason }).reason);
    },
  ),
  cmd(
    'undo',
    { type: 'organisation.reactivate', label: 'Reactivate', scope: 'clients.write', target: 'organisations' },
    async ({ get, actor, id }) => {
      await get(SuperAdminService).reactivate(actor, id);
    },
  ),
  cmd(
    'live',
    {
      type: 'organisation.invite',
      label: 'Send the invitation',
      description: 'Emails the first administrator the link to sign in. Only for someone who has not signed in yet.',
      scope: 'clients.write',
      target: 'organisations',
    },
    async ({ get, actor, id }) => {
      const r = await get(ClientInvitationService).resend(actor, id);
      return { message: r.sent ? `Sent to ${r.to}` : `Not sent yet, it will be tried again: ${r.detail}` };
    },
  ),
  cmd(
    'undo',
    {
      type: 'user.create',
      label: 'Add a member',
      description: 'The person gets an email with a one-time link to choose a password.',
      scope: 'users.write',
      target: 'organisations',
      fields: [must('name', 'Name'), must('email', 'Email'), must('role', 'Role', 'select', { options: ROLES })],
    },
    async ({ get, actor, id, p }) => {
      needEmail();
      await get(ConsoleService).mayChangeMembers(MASTER, id);
      await get(SuperAdminService).createUser(actor, id, parseBody(createUserSchema, p));
      return { message: `${text(p.name)} (${text(p.email)}) is added` };
    },
  ),
  cmd(
    'undo',
    {
      type: 'feature.switch',
      label: 'Switch',
      scope: 'features.write',
      target: 'client-features',
      fields: [
        must('surface', 'Where', 'select', { options: choices(['both', 'Web and mobile app'], ['web', 'Web'], ['mobile', 'Mobile app']) }),
        must('on', 'Set to', 'select', { options: choices(['on', 'On'], ['off', 'Off'], ['plan', 'What the plan says']) }),
      ],
    },
    async ({ get, actor, id, p }) => {
      const [tenantId = '', feature] = id.split(':');
      const on = p.on === 'plan' ? null : p.on === 'on';
      await get(SuperAdminService).setOrganizationFeature(
        actor,
        tenantId,
        parseBody(featureChangeSchema, { feature, surface: p.surface, on }),
      );
    },
  ),

  // Members, on their own list and on the client's page
  ...memberCommands('users', ''),
  ...memberCommands('client-members', '.client'),

  // Plans
  cmd(
    'undo',
    {
      type: 'plan.create',
      label: 'Add a plan',
      scope: 'plans.write',
      target: null,
      list: 'plans',
      fields: [must('code', 'Code', 'text', { help: 'Lower-case letters, digits, - and _. It cannot be changed later.' }), ...planFields],
    },
    async ({ get, actor, p }) => {
      await get(SuperAdminService).createPlan(actor, parseBody(newPlanSchema, { code: p.code, ...planBody(p) }));
    },
  ),
  cmd(
    'undo',
    {
      type: 'plan.update',
      label: 'Edit',
      description: 'Every client on this plan gets the new limits and features at once.',
      scope: 'plans.write',
      target: 'plans',
      sensitive: true,
      fields: planFields,
    },
    async ({ get, actor, id, p }) => {
      const svc = get(SuperAdminService);
      const now = (await svc.listPlans()).find((x) => x.code === id);
      if (!now) throw new NotFoundException('Plan not found');
      await svc.updatePlan(actor, id, parseBody(planSchema, { ...planBody(p), sortOrder: now.sortOrder }));
      return now.organizations ? { warnings: [`${now.organizations} client(s) are on this plan`] } : {};
    },
  ),
  cmd(
    'undo',
    {
      type: 'plan.delete',
      label: 'Delete',
      description: 'Only a plan that no client is on can be deleted.',
      scope: 'plans.write',
      target: 'plans',
      sensitive: true,
    },
    async ({ get, actor, id }) => {
      await get(SuperAdminService).deletePlan(actor, id);
    },
  ),

  // Support
  cmd(
    'live',
    {
      type: 'ticket.status',
      label: 'Change status',
      description: 'The member is told in SampCode, and by email when email is set up.',
      scope: 'tickets.write',
      target: 'tickets',
      fields: [
        must('status', 'Status', 'select', {
          options: choices(['OPEN', 'Open'], ['IN_PROGRESS', 'In progress'], ['RESOLVED', 'Resolved'], ['CLOSED', 'Closed']),
          from: 'statusKey',
        }),
        field('note', 'Message to the member', 'textarea'),
      ],
    },
    async ({ get, actor, id, p }) => {
      await get(SupportService).setTicketStatus(actor, id, { status: p.status, note: text(p.note) });
    },
  ),
  cmd(
    'live',
    {
      type: 'chat.reply',
      label: 'Reply',
      scope: 'tickets.write',
      target: 'chats',
      fields: [must('body', 'Message', 'textarea')],
    },
    async ({ get, actor, id, p }) => {
      await get(SupportService).reply(actor, id, { body: p.body });
    },
  ),
  cmd('undo', { type: 'chat.resolve', label: 'Mark as resolved', scope: 'tickets.write', target: 'chats' }, async ({ get, actor, id }) => {
    await get(SupportService).setChatStatus(actor, id, { status: 'RESOLVED' });
  }),
  cmd('undo', { type: 'chat.reopen', label: 'Reopen', scope: 'tickets.write', target: 'chats' }, async ({ get, actor, id }) => {
    await get(SupportService).setChatStatus(actor, id, { status: 'OPEN' });
  }),

  // Website
  cmd(
    'undo',
    {
      type: 'website.general',
      label: 'Edit the site',
      scope: 'settings.write',
      target: 'website',
      fields: [
        field('siteUrl', 'Site address', 'text', { from: 'siteUrl', help: 'https://host, without a path' }),
        field('indexable', 'Show the site in search engines', 'boolean', { from: 'indexable' }),
        field('ogImage', 'Sharing picture', 'text', { from: 'ogImage', help: 'An https address or a path starting with /' }),
        field('twitterHandle', 'X (Twitter) name', 'text', { from: 'twitterHandle' }),
        field('googleVerification', 'Google Search Console code', 'text', { from: 'googleVerification' }),
        field('bingVerification', 'Bing code', 'text', { from: 'bingVerification' }),
        field('ga4Id', 'Google Analytics 4 id', 'text', { from: 'ga4Id' }),
        field('gtmId', 'Google Tag Manager id', 'text', { from: 'gtmId' }),
      ],
    },
    async (c) => {
      const { indexable, ...p } = c.p;
      const texts = ['siteUrl', 'ogImage', 'twitterHandle', 'googleVerification', 'bingVerification', 'ga4Id', 'gtmId'];
      const values = Object.fromEntries(texts.map((k) => [k, text(p[k])]));
      await website(c, (s) => ({ ...s, ...values, indexable: !!indexable }));
    },
  ),
  cmd(
    'undo',
    {
      type: 'website.page',
      label: 'Edit the page',
      scope: 'settings.write',
      target: 'website',
      fields: [
        field('title', 'Title', 'text', { from: 'title', help: 'Empty: the built-in title' }),
        field('description', 'Description', 'textarea', { from: 'description', help: 'Empty: the built-in description' }),
        field('keywords', 'Keywords', 'textarea', { from: 'keywords', help: 'Separated by commas' }),
        field('indexable', 'Show the page in search engines', 'boolean', { from: 'indexable' }),
      ],
    },
    async (c) => {
      if (c.id !== 'whySampcode' && c.id !== 'login') throw new NotFoundException('Page not found');
      const page = {
        title: text(c.p.title),
        description: text(c.p.description),
        keywords: text(c.p.keywords)
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean),
        indexable: !!c.p.indexable,
      };
      await website(c, (s) => ({ ...s, pages: { ...s.pages, [c.id]: page } }));
    },
  ),

  // Automation
  ...([true, false] as const).map((enabled) =>
    cmd(
      'undo',
      {
        type: enabled ? 'rule.on' : 'rule.off',
        label: enabled ? 'Switch on' : 'Switch off',
        scope: 'settings.write',
        target: 'automation',
      },
      async ({ get, actor, id }) => {
        const rule = await get(PlatformAutomationService).update(actor, id, { enabled });
        // The rule has no online-payment check of its own, as on SampCode's own page.
        const movesPlans = enabled && rule.actions.some((a) => a.type === 'change_plan');
        return movesPlans ? { warnings: ['This rule changes plans, also for clients who pay through Stripe.'] } : {};
      },
    ),
  ),
  cmd(
    'undo',
    { type: 'rule.delete', label: 'Delete', scope: 'settings.write', target: 'automation', sensitive: true },
    async ({ get, actor, id }) => {
      await get(PlatformAutomationService).remove(actor, id);
    },
  ),

  // Console admins and sign-in rules
  cmd(
    'undo',
    {
      type: 'admin.create',
      label: 'Add a Console admin',
      description: 'The person gets an email with a one-time link to choose a password.',
      scope: 'admins.write',
      target: null,
      list: 'admins',
      sensitive: true,
      fields: [must('name', 'Name'), must('email', 'Email'), ...adminFields],
    },
    async ({ get, actor, p }) => {
      needEmail();
      await get(ConsoleAuthService).addAdmin(by(actor), { name: p.name, email: p.email, role: p.role, permissions: picked(p.permissions) });
    },
  ),
  cmd(
    'undo',
    { type: 'admin.role', label: 'Change role', scope: 'admins.write', target: 'admins', sensitive: true, fields: adminFields },
    async ({ get, actor, id, p }) => {
      await get(ConsoleAuthService).updateAdmin(by(actor), id, { role: p.role, permissions: picked(p.permissions) });
    },
  ),
  ...([true, false] as const).map((disabled) =>
    cmd(
      'undo',
      {
        type: disabled ? 'admin.disable' : 'admin.enable',
        label: disabled ? 'Disable' : 'Enable',
        description: disabled ? 'Signs the person out of the Console at once.' : '',
        scope: 'admins.write',
        target: 'admins',
        sensitive: disabled,
      },
      async ({ get, actor, id }) => {
        await get(ConsoleAuthService).updateAdmin(by(actor), id, { disabled });
      },
    ),
  ),
  cmd(
    'undo',
    {
      type: 'admin.link',
      label: 'Send a password link',
      description: 'Emails the person a one-time link to choose a new password.',
      scope: 'admins.write',
      target: 'admins',
    },
    async ({ get, actor, id }) => {
      needEmail();
      await get(ConsoleAuthService).newLink(by(actor), id);
    },
  ),
  cmd(
    'undo',
    {
      type: 'security.update',
      label: 'Edit',
      scope: 'admins.write',
      target: 'security',
      fields: [
        field('requireTwoStep', 'Two-step sign-in for every Console admin', 'boolean', { from: 'requireTwoStep' }),
        must('sessionHours', 'Hours until sign-out', 'number', { min: 1, max: 72, from: 'sessionHours' }),
      ],
    },
    async ({ get, actor, p }) => {
      await get(ConsoleAuthService).saveSecurity(by(actor), { requireTwoStep: !!p.requireTwoStep, sessionHours: p.sessionHours });
    },
  ),
];
