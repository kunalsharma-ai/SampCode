import { oidcUrl } from '../platform/platform-oidc.service';
import { FEATURES } from '../super-admin/features';
import { COMMANDS } from './commands';
import type { Manifest, ResourceDefinition } from './contract';

/** What SampCode offers the Master Samp Console, in the shape of its integration contract (version 1). */
export const MASTER_APP_KEY = 'sampcode';
export const CONNECTION_SCOPE = 'connection';
export const STATS_SCOPE = 'stats.read';
export const EMAIL_READ = 'email.read';
export const EMAIL_WRITE = 'email.write';
export const TRIAL = { readScope: 'trial.read', writeScope: 'trial.write', startScope: 'trial.start' };
export const PLANS_READ = 'plans.read';
export const PLANS_WRITE = 'plans.write';
export const OIDC_READ = 'oidc.read';
export const OIDC_WRITE = 'oidc.write';
export const IDENTITY_READ = 'identity.read';
export const IDENTITY_WRITE = 'identity.write';
export const CONTROLS_READ = 'controls.read';
export const CONTROLS_WRITE = 'controls.write';
export const LAUNCH_SCOPE = 'console.open';

const scope = (key: string, label: string, area: Manifest['scopes'][number]['area']) => ({
  key,
  label,
  area,
  access: key.endsWith('.write') ? ('write' as const) : ('read' as const),
});
const SCOPES = [
  scope('clients.read', 'See client organizations, their members and recent activity', 'clients'),
  scope('clients.write', 'Add, rename, suspend and invite clients', 'clients'),
  scope('subscriptions.read', 'See online payments and plan requests', 'subscriptions'),
  scope('subscriptions.write', "Change a client's plan, status and end date", 'subscriptions'),
  scope('users.read', 'See members of every organization, with their email addresses', 'users'),
  scope('users.write', 'Add and disable members, send password links', 'users'),
  scope('admins.read', 'See Console admins and sign-in rules', 'admins'),
  scope('admins.write', 'Add and change Console admins and sign-in rules', 'admins'),
  { key: LAUNCH_SCOPE, label: "Open SampCode's own Console, already signed in", area: 'admins' as const, access: 'write' as const },
  scope(PLANS_READ, 'See plans, prices and limits', 'plans'),
  scope(PLANS_WRITE, 'Add, change and delete plans', 'plans'),
  scope('features.read', 'See features and which plans include them', 'features'),
  scope('features.write', 'Switch features on or off for a client', 'features'),
  scope('tickets.read', 'Read support tickets and chats', 'tickets'),
  scope('tickets.write', 'Answer chats and change ticket status', 'tickets'),
  scope('integrations.read', 'See which integrations are on, without any keys', 'integrations'),
  scope('settings.read', 'See website and automation settings', 'settings'),
  scope('settings.write', 'Change website and automation settings', 'settings'),
  scope('audit.read', 'See what administrators changed', 'audit'),
  scope(STATS_SCOPE, 'See counts', 'stats'),
  scope(EMAIL_READ, 'See email settings', 'settings'),
  scope(EMAIL_WRITE, 'Change email settings and send tests', 'settings'),
  scope(TRIAL.readScope, 'See what a free trial includes', 'subscriptions'),
  scope(TRIAL.writeScope, 'Change what a free trial includes', 'subscriptions'),
  { key: TRIAL.startScope, label: 'Start a free trial for a new client', area: 'clients' as const, access: 'write' as const },
  scope(OIDC_READ, 'See OIDC sign-in settings', 'settings'),
  scope(OIDC_WRITE, 'Change OIDC sign-in settings', 'settings'),
  scope(CONTROLS_READ, 'See the switches for the whole application', 'settings'),
  scope(CONTROLS_WRITE, 'Close or open the application, sign-in and features for everybody', 'settings'),
  scope(IDENTITY_READ, 'See who has an account', 'users'),
  scope(IDENTITY_WRITE, 'Suspend a person everywhere', 'users'),
];

type Kind = 'text' | 'number' | 'date' | 'status' | 'boolean';
type Columns = Record<string, [label: string, kind?: Kind]>;
const list = (
  group: string,
  resource: string,
  label: string,
  scopeKey: string,
  c: Columns,
  more: Partial<Pick<ResourceDefinition, 'details' | 'parent' | 'description'>> = {},
): ResourceDefinition => ({
  resource,
  label,
  group,
  scope: scopeKey,
  details: false,
  ...more,
  columns: Object.entries(c).map(([key, [l, kind = 'text']]) => ({ key, label: l, kind })),
});

/** The same sections, under the same headings, as SampCode's own Console. */
export const LISTS: ResourceDefinition[] = [
  list(
    'Clients',
    'organisations',
    'Clients',
    'clients.read',
    {
      name: ['Organization'],
      email: ['Contact email'],
      plan: ['Plan'],
      status: ['Status', 'status'],
      endsOn: ['Ends', 'date'],
      members: ['Members', 'number'],
      projects: ['Projects', 'number'],
      requestedPlan: ['Asked for plan'],
      lastActiveAt: ['Last active', 'date'],
      createdAt: ['Registered', 'date'],
    },
    { details: true },
  ),
  list(
    'Clients',
    'client-members',
    'Members',
    'clients.read',
    { name: ['Name'], email: ['Email'], role: ['Role'], status: ['Status', 'status'], lastSeenAt: ['Last active', 'date'] },
    { parent: 'organisations' },
  ),
  list(
    'Clients',
    'client-features',
    'Features',
    'clients.read',
    { name: ['Feature'], group: ['Group'], web: ['Web'], mobile: ['Mobile app'] },
    { parent: 'organisations', description: 'What this client can use. "Plan" means the plan decides.' },
  ),
  list('Clients', 'users', 'Users', 'users.read', {
    name: ['Name'],
    email: ['Email'],
    organization: ['Organization'],
    role: ['Role'],
    superAdmin: ['Super admin', 'boolean'],
    mobileApp: ['Mobile app', 'boolean'],
    status: ['Status', 'status'],
    lastSeenAt: ['Last active', 'date'],
  }),
  list(
    'Plans and billing',
    'plans',
    'Plans',
    'plans.read',
    {
      name: ['Plan'],
      status: ['Status', 'status'],
      price: ['Price'],
      seats: ['Team seats'],
      interviewers: ['Interviewers'],
      liveSurveys: ['Live surveys'],
      completes: ['Completes a month'],
      features: ['Web features', 'number'],
      clients: ['Clients on it', 'number'],
    },
    { details: true },
  ),
  list('Plans and billing', 'features', 'Features', 'features.read', {
    name: ['Feature'],
    group: ['Group'],
    web: ['Plans, web'],
    mobile: ['Plans, mobile app'],
  }),
  list(
    'Plans and billing',
    'online-payments',
    'Online payments',
    'subscriptions.read',
    { client: ['Client'], plan: ['Plan'], status: ['Status', 'status'], periodEnd: ['Paid until', 'date'] },
    { description: 'Clients who pay through Stripe. Their plan follows Stripe and cannot be changed here.' },
  ),
  list('Plans and billing', 'plan-requests', 'Plan requests', 'subscriptions.read', {
    client: ['Client'],
    plan: ['Plan now'],
    wants: ['Asks for'],
    by: ['Asked by'],
    at: ['When', 'date'],
  }),
  list(
    'Support',
    'tickets',
    'Support tickets',
    'tickets.read',
    {
      ticket: ['Number'],
      subject: ['Subject'],
      client: ['Organization'],
      raisedBy: ['From'],
      priority: ['Priority'],
      status: ['Status', 'status'],
      createdAt: ['Raised', 'date'],
      updatedAt: ['Last change', 'date'],
    },
    { details: true },
  ),
  list(
    'Support',
    'chats',
    'Support chats',
    'tickets.read',
    {
      member: ['Member'],
      client: ['Organization'],
      lastMessage: ['Last message'],
      unread: ['Unread', 'number'],
      status: ['Status', 'status'],
      lastMessageAt: ['When', 'date'],
    },
    { details: true },
  ),
  list(
    'Platform',
    'integrations',
    'Integrations',
    'integrations.read',
    { name: ['Integration'], category: ['Kind'], status: ['Status', 'status'], updatedAt: ['Last change', 'date'] },
    { description: "Keys are entered in SampCode's own Console and are never shown here." },
  ),
  list('Platform', 'website', 'Website & SEO', 'settings.read', {
    name: ['Part'],
    title: ['Title'],
    description: ['Description'],
    indexable: ['In search engines', 'boolean'],
  }),
  list(
    'Platform',
    'automation',
    'Automation',
    'settings.read',
    {
      name: ['Rule'],
      summary: ['What it does'],
      status: ['Status', 'status'],
      runs: ['Times run', 'number'],
      lastRunAt: ['Last checked', 'date'],
    },
    { details: true },
  ),
  list('Security', 'admins', 'Console admins', 'admins.read', {
    name: ['Name'],
    email: ['Email'],
    role: ['Role'],
    status: ['Status', 'status'],
    twoStep: ['Two-step sign-in', 'boolean'],
    lastLoginAt: ['Last sign-in', 'date'],
  }),
  list('Security', 'security', 'Sign-in rules', 'admins.read', {
    name: ['Rules'],
    requireTwoStep: ['Two-step required', 'boolean'],
    sessionHours: ['Hours until sign-out', 'number'],
  }),
  list('Security', 'audit', 'Administration log', 'audit.read', {
    at: ['When', 'date'],
    who: ['Who'],
    what: ['What'],
    organization: ['Organization'],
  }),
];

const env = process.env.NODE_ENV;
export const manifest = (): Manifest => ({
  contract: 1,
  application: {
    key: MASTER_APP_KEY,
    name: 'SampCode',
    version: process.env.APP_VERSION || 'unversioned',
    environment: env === 'production' || env === 'staging' || env === 'test' ? env : 'development',
  },
  modules: FEATURES.map((f) => ({ key: f.key, label: f.label })),
  scopes: SCOPES,
  launch: { scope: LAUNCH_SCOPE },
  resources: LISTS,
  commands: COMMANDS.map((c) => c.def),
  email: { readScope: EMAIL_READ, writeScope: EMAIL_WRITE },
  trial: TRIAL,
  plans: { readScope: PLANS_READ, writeScope: PLANS_WRITE },
  oidc: { readScope: OIDC_READ, writeScope: OIDC_WRITE },
  controls: { readScope: CONTROLS_READ, writeScope: CONTROLS_WRITE },
  identity: {
    readScope: IDENTITY_READ,
    writeScope: IDENTITY_WRITE,
    startUrl: oidcUrl('start'),
    backchannelUrl: oidcUrl('backchannel-logout'),
  },
});
