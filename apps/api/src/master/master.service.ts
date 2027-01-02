import { createHash } from 'node:crypto';
import type { AuthUser } from '../auth/auth.types';
import { type PrismaService } from '../common/prisma.service';
import { type ConsoleAuthService } from '../console/console-auth.service';
import { type ConsoleService } from '../console/console.service';
import { BadRequestException, NotFoundException } from '../http/errors';
import { type IntegrationSettingsService } from '../platform/integration-settings.service';
import { FEATURES, type Surface } from '../super-admin/features';
import { type PlatformAutomationService } from '../super-admin/platform-automation.service';
import { type SuperAdminService } from '../super-admin/super-admin.service';
import { type SupportService } from '../support/support.service';
import { type WebsiteSeoService } from '../website/website-seo';
import type { Detail, MasterClaims, Page, Row } from './contract';

type Field = string | number | boolean | Date | null | undefined;
export interface ListQuery {
  q?: string;
  /** The record a list stands inside, such as the client of a list of members. */
  parent?: string;
  after?: string;
  limit: number;
}

const SOON_MS = 30 * 86_400_000;
const ACTIVE_MS = 30 * 86_400_000;
/** Administrative actions only: what people do inside a client's own workspace stays there. */
const ADMIN_ACTIONS = ['super.', 'console.', 'platform.'];
const words = (s: string) => {
  const t = s.replace(/[._]/g, ' ').toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** These change by themselves, so they do not make a record a newer version. */
const MOVING = new Set([
  'lastActiveAt',
  'lastSeenAt',
  'lastLoginAt',
  'lastMessageAt',
  'lastRunAt',
  'unread',
  'members',
  'projects',
  'clients',
  'runs',
]);
const ON = (v: boolean | undefined) => (v === undefined ? 'Plan' : v ? 'On' : 'Off');

/** One record for the Master Console. The version changes whenever a field that an administrator can change does. */
function row(id: string, label: string, input: Record<string, Field>, commands?: string[]): Row {
  const fields = Object.fromEntries(
    Object.entries(input).map(([k, v]) => [
      k,
      v instanceof Date ? v.toISOString() : typeof v === 'string' ? v.slice(0, 4000) : (v ?? null),
    ]),
  );
  const version = createHash('sha256')
    .update(JSON.stringify(Object.entries(fields).filter(([k]) => !MOVING.has(k))))
    .digest('base64url')
    .slice(0, 22);
  return { id, version, label: label.slice(0, 300) || id, fields, ...(commands ? { commands } : {}) };
}
interface Part {
  skip: number;
  take: number;
  id?: string;
}
const offset = (q: ListQuery) => {
  if (q.after && !/^\d{1,7}$/.test(q.after)) throw new BadRequestException('Unknown page');
  return Number(q.after ?? 0);
};
const needParent = (id: string | undefined) => {
  if (!id) throw new BadRequestException('This list needs a parent record');
  return id;
};
const subscription = (s: string) => (s === 'trialing' ? 'Trial' : words(s));
const who = (e: { actor: { name?: string | null; email?: string | null } | null }) =>
  e.actor ? (e.actor.name ?? e.actor.email ?? 'Removed member') : 'Automation';

/** Reads for the Master Samp Console, from the services behind the SampCode Console's own screens. Nothing here writes. */
export class MasterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly admin: SuperAdminService,
    private readonly consoleAuth: ConsoleAuthService,
    private readonly console: ConsoleService,
    private readonly support: SupportService,
    private readonly integrations: IntegrationSettingsService,
    private readonly automation: PlatformAutomationService,
    private readonly website: () => WebsiteSeoService,
  ) {}

  /** For reads of services that ask who is looking. */
  private readonly reader: AuthUser = {
    id: 'master',
    tenantId: 'platform',
    role: 'ADMIN',
    email: 'Master Console',
    projectScope: 'ALL',
    superAdmin: true,
    consoleAdmin: { name: 'Master Console' },
  };

  /** How a Master Console administrator appears in SampCode's audit log. The guard has checked what they may do. */
  async actor(claims: MasterClaims): Promise<AuthUser> {
    const operator = await this.prisma.tenant.findFirst({ where: { platformOperator: true }, select: { id: true } });
    const name = `Master Console: ${String(claims.name).slice(0, 120)}`;
    return {
      id: `master:${String(claims.sub).slice(0, 80)}`,
      tenantId: operator?.id ?? 'platform',
      role: 'ADMIN',
      email: name,
      projectScope: 'ALL',
      superAdmin: true,
      consoleAdmin: { name },
    };
  }

  health() {
    return this.console.health();
  }

  /** SampCode has no approval of new clients and keeps no website enquiries, so those counts are not sent. */
  async stats() {
    const now = new Date();
    const orgs = (where: object = {}) => this.prisma.tenant.count({ where });
    const live = { suspendedAt: null };
    const [total, suspended, active, trial, expired, cancelled, soon, users, usersActive, open, resolved] = await Promise.all([
      orgs(),
      orgs({ suspendedAt: { not: null } }),
      orgs({ ...live, subscriptionStatus: 'active' }),
      orgs({ ...live, subscriptionStatus: 'trialing' }),
      orgs({ ...live, subscriptionStatus: 'expired' }),
      orgs({ ...live, subscriptionStatus: 'cancelled' }),
      orgs({
        ...live,
        subscriptionStatus: { in: ['active', 'trialing'] },
        subscriptionEndsAt: { gte: now, lte: new Date(now.getTime() + SOON_MS) },
      }),
      this.prisma.user.count({ where: { disabledAt: null } }),
      this.prisma.user.count({ where: { disabledAt: null, lastSeenAt: { gte: new Date(now.getTime() - ACTIVE_MS) } } }),
      this.prisma.supportTicket.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
      this.prisma.supportTicket.count({ where: { status: { in: ['RESOLVED', 'CLOSED'] } } }),
    ]);
    return {
      clientsTotal: total,
      clientsActive: active + trial,
      clientsInactive: expired + cancelled,
      clientsSuspended: suspended,
      clientsTrial: trial,
      usersTotal: users,
      usersActive,
      subscriptionsActive: active,
      subscriptionsExpiringSoon: soon,
      subscriptionsExpired: expired,
      ticketsOpen: open,
      ticketsResolved: resolved,
    };
  }

  list(resource: string, q: ListQuery): Promise<Page> {
    if (resource === 'organisations')
      return this.paged(
        q,
        (part) => this.clients(q.q, part),
        () => this.admin.countOrganizations(q.q),
      );
    if (resource === 'users')
      return this.paged(
        q,
        (part) => this.users(q.q, part),
        () => this.admin.countUsers(q.q),
      );
    if (resource === 'audit') return this.audit(q);
    return this.whole(resource, q);
  }

  /** One record, as the list shows it, or null. */
  async find(resource: string, id: string): Promise<Row | null> {
    const only = { skip: 0, take: 1, id };
    if (resource === 'organisations') return (await this.clients(undefined, only))[0] ?? null;
    if (resource === 'users') return (await this.users(undefined, only))[0] ?? null;
    if (resource === 'client-members') return (await this.users(undefined, only, '.client'))[0] ?? null;
    const parent = resource === 'client-features' ? id.split(':')[0] : undefined;
    return (await this.short(resource, parent)).find((r) => r.id === id) ?? null;
  }

  private async paged(q: ListQuery, read: (p: Part) => Promise<Row[]>, count: () => Promise<number>): Promise<Page> {
    const from = offset(q);
    const [items, total] = await Promise.all([read({ skip: from, take: q.limit }), count()]);
    return { items, next: from + q.limit < total ? String(from + q.limit) : null, total };
  }

  /** Short lists are read whole: search and paging happen here. */
  private async whole(resource: string, q: ListQuery): Promise<Page> {
    const rows = await this.short(resource, q.parent);
    const needle = q.q?.toLowerCase();
    const found = needle ? rows.filter((r) => Object.values(r.fields).join('\n').toLowerCase().includes(needle)) : rows;
    const from = offset(q);
    return {
      items: found.slice(from, from + q.limit),
      next: from + q.limit < found.length ? String(from + q.limit) : null,
      total: found.length,
    };
  }

  private short(resource: string, parent?: string): Promise<Row[]> {
    switch (resource) {
      case 'client-members':
        return this.users(undefined, { skip: 0, take: 500 }, '.client', needParent(parent));
      case 'client-features':
        return this.clientFeatures(needParent(parent));
      case 'plans':
        return this.plans();
      case 'features':
        return this.features();
      case 'online-payments':
        return this.onlinePayments();
      case 'plan-requests':
        return this.planRequests();
      case 'tickets':
        return this.tickets();
      case 'chats':
        return this.chats();
      case 'integrations':
        return this.integrationRows();
      case 'website':
        return this.websiteRows();
      case 'automation':
        return this.rules();
      case 'admins':
        return this.admins();
      case 'security':
        return this.security();
      default:
        throw new NotFoundException();
    }
  }

  // ---- Lists -----------------------------------------------------------------------------------

  private async clients(q: string | undefined, part: Part) {
    const rows = await this.admin.listOrganizations(q, undefined, part);
    // Notes are not in the list of the Console, but they can be edited from here.
    const notes = new Map(
      (await this.prisma.tenant.findMany({ where: { id: { in: rows.map((o) => o.id) } }, select: { id: true, adminNotes: true } })).map(
        (t) => [t.id, t.adminNotes],
      ),
    );
    return rows.map((o) =>
      row(
        o.id,
        o.name,
        {
          name: o.name,
          email: o.admins[0]?.email,
          plan: o.planName,
          planId: o.plan,
          status: o.suspendedAt ? 'Suspended' : subscription(o.subscriptionStatus),
          subscription: o.subscriptionStatus,
          endsOn: o.subscriptionEndsAt,
          endsOnDay: o.subscriptionEndsAt?.toISOString().slice(0, 10),
          members: o.members,
          projects: o.projects,
          requestedPlan: o.planRequest?.planName,
          notes: notes.get(o.id),
          lastActiveAt: o.lastActiveAt,
          createdAt: o.createdAt,
        },
        [
          'organisation.update',
          'subscription.change',
          ...(o.suspendedAt ? ['organisation.reactivate'] : o.platformOperator ? [] : ['organisation.suspend']),
          ...(o.admins.some((a) => a.lastSeenAt) ? [] : ['organisation.invite']),
          ...(o.platformOperator ? [] : ['user.create']),
        ],
      ),
    );
  }

  private async users(q: string | undefined, part: Part, suffix = '', tenantId?: string) {
    const rows = await this.admin.listUsers(q, tenantId, part);
    return rows.map((u) =>
      row(
        u.id,
        u.name,
        {
          name: u.name,
          email: u.email,
          organization: u.tenant.name,
          clientId: u.tenant.id,
          role: words(u.role),
          superAdmin: u.superAdmin,
          mobileApp: u.mobileAccess,
          status: u.disabledAt ? 'Disabled' : 'Active',
          lastSeenAt: u.lastSeenAt,
        },
        (u.disabledAt
          ? ['user.enable']
          : ['user.disable', u.mobileAccess ? 'user.mobile-off' : 'user.mobile-on', 'user.password-link']
        ).map((c) => c + suffix),
      ),
    );
  }

  private async clientFeatures(tenantId: string) {
    const o = await this.admin.organization(tenantId);
    const say = (s: Surface, key: string) => {
      const set = o.overrides[s]?.[key];
      const inPlan = (s === 'web' ? o.plan.webFeatures : o.plan.mobileFeatures).includes(key);
      return set === undefined ? `${ON(set)}: ${inPlan ? 'on' : 'off'}` : ON(set);
    };
    return FEATURES.map((f) =>
      row(`${tenantId}:${f.key}`, `${f.label}, ${o.organization.name}`, {
        name: f.label,
        group: f.group,
        web: f.surfaces.includes('web') ? say('web', f.key) : 'Not on the web',
        mobile: f.surfaces.includes('mobile') ? say('mobile', f.key) : 'Not in the app',
        clientId: tenantId,
        client: o.organization.name,
      }),
    );
  }

  private async plans() {
    const limit = (n: number | null) => (n === null ? 'Unlimited' : n.toLocaleString('en'));
    return (await this.admin.listPlans()).map((p) =>
      row(p.code, p.name, {
        name: p.name,
        status: p.active ? 'Offered' : 'Not offered',
        price: p.shownPrice
          ? `${p.shownPrice.currency} ${(p.shownPrice.priceCents / 100).toFixed(2)} a ${p.shownPrice.interval}`
          : p.free
            ? 'Free'
            : p.priceCents && p.paidOnline
              ? 'Not on sale in Stripe yet'
              : 'No price set',
        seats: limit(p.limits.seats),
        interviewers: limit(p.limits.interviewers),
        liveSurveys: limit(p.limits.liveSurveys),
        completes: limit(p.limits.completesPerMonth),
        features: p.webFeatures.length,
        clients: p.organizations,
        description: p.description,
        priceAmount: p.priceCents / 100,
        currency: p.currency,
        interval: p.interval,
        seatsLimit: p.limits.seats,
        interviewersLimit: p.limits.interviewers,
        liveSurveysLimit: p.limits.liveSurveys,
        completesLimit: p.limits.completesPerMonth,
        sso: p.limits.sso,
        scim: p.limits.scim,
        webFeatures: p.webFeatures.join(','),
        mobileFeatures: p.mobileFeatures.join(','),
        active: p.active,
      }),
    );
  }

  private async features() {
    const plans = await this.admin.listPlans();
    const having = (key: string, list: 'webFeatures' | 'mobileFeatures') =>
      plans
        .filter((p) => p[list].includes(key))
        .map((p) => p.name)
        .join(', ') || 'None';
    return FEATURES.map((f) =>
      row(f.key, f.label, {
        name: f.label,
        group: f.group,
        web: f.surfaces.includes('web') ? having(f.key, 'webFeatures') : 'Not on the web',
        mobile: f.surfaces.includes('mobile') ? having(f.key, 'mobileFeatures') : 'Not in the app',
      }),
    );
  }

  private async onlinePayments() {
    return (await this.console.billingOverview()).online.map((o) =>
      row(o.id, o.name, {
        client: o.name,
        clientId: o.id,
        plan: o.planName,
        status: words(o.status ?? 'unknown'),
        periodEnd: o.periodEnd,
      }),
    );
  }

  private async planRequests() {
    return (await this.console.billingOverview()).requests.map((r) =>
      row(r.id, r.name, { client: r.name, clientId: r.id, plan: r.planName, wants: r.wants, by: r.by, at: r.at }),
    );
  }

  private async tickets() {
    return (await this.support.inboxTickets(this.reader)).map((t) =>
      row(t.id, `${t.number} ${t.subject}`, {
        ticket: t.number,
        subject: t.subject,
        client: String((t as { organization?: unknown }).organization ?? ''),
        raisedBy: String((t as { member?: unknown }).member ?? ''),
        priority: words(t.priority),
        status: words(t.status),
        statusKey: t.status,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
      }),
    );
  }

  private async chats() {
    return (await this.support.inboxChats(this.reader)).map((c) =>
      row(
        c.id,
        c.member.name,
        {
          member: c.member.name,
          client: c.organization,
          lastMessage: c.lastMessage?.body,
          unread: c.unread,
          status: words(c.status),
          lastMessageAt: c.lastMessageAt,
        },
        ['chat.reply', c.status === 'OPEN' ? 'chat.resolve' : 'chat.reopen'],
      ),
    );
  }

  private async integrationRows() {
    return (await this.integrations.list(this.reader)).integrations.map((i) =>
      row(i.key, i.name, {
        name: i.name,
        category: i.category,
        status: i.enabled ? 'On' : i.switchedOn ? 'Incomplete' : 'Off',
        updatedAt: i.updatedAt,
      }),
    );
  }

  private async websiteRows() {
    const { settings: s } = await this.website().get();
    const page = (id: 'whySampcode' | 'login', name: string) => {
      const p = s.pages?.[id] ?? {};
      return row(
        id,
        name,
        { name, title: p.title, description: p.description, keywords: p.keywords?.join(', '), indexable: p.indexable ?? true },
        ['website.page'],
      );
    };
    const { pages: _pages, ...site } = s;
    return [
      row(
        'general',
        'The whole site',
        { name: 'The whole site', title: s.siteUrl, description: null, ...site, indexable: s.indexable ?? true },
        ['website.general'],
      ),
      page('whySampcode', 'Why SampCode page'),
      page('login', 'Sign-in page'),
    ];
  }

  private async rules() {
    return (await this.automation.list()).map((r) =>
      row(r.id, r.name, { name: r.name, summary: r.summary, status: r.enabled ? 'On' : 'Off', runs: r.runs, lastRunAt: r.lastRunAt }, [
        r.enabled ? 'rule.off' : 'rule.on',
        'rule.delete',
      ]),
    );
  }

  private async admins() {
    return (await this.consoleAuth.admins()).map((a) =>
      row(
        a.id,
        a.name,
        {
          name: a.name,
          email: a.email,
          role: words(a.role),
          roleKey: a.role,
          permissions: a.role === 'CUSTOM' ? a.permissions.join(',') : '',
          status: words(a.status),
          twoStep: a.twoStep,
          lastLoginAt: a.lastLoginAt,
        },
        a.status === 'disabled' ? ['admin.enable', 'admin.role'] : ['admin.role', 'admin.link', 'admin.disable'],
      ),
    );
  }

  private async security() {
    const s = await this.consoleAuth.security();
    return [row('console', 'Sign-in rules', { name: 'Sign-in to the SampCode Console', ...s })];
  }

  // ---- Record pages ----------------------------------------------------------------------------

  async detail(resource: string, id: string): Promise<Detail> {
    const found = await this.find(resource, id);
    if (!found) throw new NotFoundException();
    const sections = resource === 'organisations' ? await this.clientPage(id) : await this.page(resource, id);
    return { row: (await this.find(resource, id)) ?? found, sections };
  }

  private async clientPage(id: string): Promise<Detail['sections']> {
    const o = await this.admin.organization(id);
    const t = o.organization;
    const invited = await this.prisma.clientInvitation.findUnique({ where: { id } });
    const use = (used: number, limit: number | null) =>
      `${used.toLocaleString('en')} of ${limit === null ? 'unlimited' : limit.toLocaleString('en')}`;
    const { usage, limits } = o.usage;
    return [
      {
        kind: 'facts',
        title: 'Subscription',
        facts: [
          { label: 'Plan', value: t.planName, kind: 'text' },
          { label: 'Status', value: subscription(t.subscriptionStatus), kind: 'status' },
          { label: 'Ends', value: t.subscriptionEndsAt?.toISOString() ?? null, kind: 'date' },
          { label: 'Pays through Stripe', value: !!t.billingSubscriptionId, kind: 'boolean' },
          ...(t.suspendedAt ? [{ label: 'Suspended because', value: t.suspendedReason ?? 'No reason given', kind: 'text' as const }] : []),
          {
            label: 'Invitation email',
            value: invited ? words(invited.status) + (invited.detail ? `: ${invited.detail}` : '') : 'None',
            kind: 'text',
          },
          { label: 'Notes', value: t.adminNotes || null, kind: 'text' },
        ],
      },
      {
        kind: 'facts',
        title: 'Use this month',
        facts: [
          { label: 'Team seats', value: use(usage.seats, limits.seats), kind: 'text' },
          { label: 'Interviewers', value: use(usage.interviewers, limits.interviewers), kind: 'text' },
          { label: 'Live surveys', value: use(usage.liveSurveys, limits.liveSurveys), kind: 'text' },
          { label: 'Completes', value: use(usage.completesThisMonth, limits.completesPerMonth), kind: 'text' },
        ],
      },
      {
        kind: 'table',
        title: 'Recent activity',
        columns: [
          { key: 'at', label: 'When', kind: 'date' },
          { key: 'who', label: 'Who', kind: 'text' },
          { key: 'what', label: 'What', kind: 'text' },
        ],
        rows: o.activity.map((e) => ({ at: e.at.toISOString(), who: who(e), what: words(e.action) })),
      },
    ];
  }

  private async page(resource: string, id: string): Promise<Detail['sections']> {
    if (resource === 'plans') {
      const p = (await this.admin.listPlans()).find((x) => x.code === id)!;
      const names = (keys: string[]) =>
        FEATURES.filter((f) => keys.includes(f.key))
          .map((f) => f.label)
          .join(', ') || 'None';
      return [
        {
          kind: 'facts',
          title: 'What is in it',
          facts: [
            { label: 'Description', value: p.description || null, kind: 'text' },
            { label: 'Single sign-on', value: p.limits.sso, kind: 'boolean' },
            { label: 'SCIM provisioning', value: p.limits.scim, kind: 'boolean' },
            { label: 'Features on the web', value: names(p.webFeatures), kind: 'text' },
            { label: 'Features in the mobile app', value: names(p.mobileFeatures), kind: 'text' },
          ],
        },
      ];
    }
    if (resource === 'tickets') {
      const t = (await this.support.inboxTickets(this.reader)).find((x) => x.id === id)!;
      return [
        {
          kind: 'facts',
          title: 'Ticket',
          facts: [
            { label: 'Email', value: t.email, kind: 'text' },
            { label: 'Phone', value: t.phone || null, kind: 'text' },
            {
              label: "Files, to open in SampCode's own Console",
              value: t.attachments.map((a) => a.name).join(', ') || 'None',
              kind: 'text',
            },
          ],
        },
        {
          kind: 'messages',
          title: 'What they wrote',
          messages: [{ who: String((t as { member?: unknown }).member ?? ''), at: t.createdAt.toISOString(), text: t.details }],
        },
      ];
    }
    if (resource === 'chats') {
      const c = await this.support.inboxChat(this.reader, id);
      return [
        {
          kind: 'messages',
          title: 'Conversation',
          messages: c.messages.slice(-300).map((m) => ({
            who: m.authorName,
            at: m.createdAt.toISOString(),
            text: m.body,
            ...(m.fromSupport ? { note: 'Support' } : {}),
          })),
        },
      ];
    }
    const runs = await this.automation.runs(id);
    return [
      {
        kind: 'table',
        title: 'Last runs',
        columns: [
          { key: 'at', label: 'When', kind: 'date' },
          { key: 'client', label: 'Client', kind: 'text' },
          { key: 'outcome', label: 'Outcome', kind: 'status' },
        ],
        rows: runs.map((r) => ({ at: r.at.toISOString(), client: r.organization.name, outcome: words(r.outcome) })),
      },
    ];
  }

  /** Newest first; the next page starts before the last entry's time. Searches the kind of action. */
  private async audit(q: ListQuery): Promise<Page> {
    if (q.after && Number.isNaN(Date.parse(q.after))) throw new BadRequestException('Unknown page');
    const r = await this.admin.activity({ actions: ADMIN_ACTIONS, contains: q.q, before: q.after, limit: q.limit });
    return {
      items: r.events.map((e) => {
        const what = words(e.action.replace(/^(super|console|platform)\./, ''));
        return row(e.id, what, {
          at: e.at,
          who: who(e),
          what,
          organization: e.organization.name,
        });
      }),
      next: r.next,
    };
  }
}
