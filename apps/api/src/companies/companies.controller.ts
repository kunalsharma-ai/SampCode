import { BadRequestException, ConflictException, NotFoundException } from '../http/errors';
import type { Router } from 'express';
import type { RouteKit } from '../http/routes';
import { z } from 'zod';
import type { Company, Prisma } from '@zapx/db';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { parseBody } from '../common/validation';
import type { AuthUser } from '../auth/auth.types';
import { CAN_EDIT } from '../auth/decorators';
import { URL_TEMPLATE, statusMap } from '../integrations/integration-config';
import { API_REQUIRED_FIELDS, CONTACT_LIMITS, checkCompanyContact, checkPhone, findCountry, logoDataUrl } from '@zapx/survey-schema';

const READERS = ['ADMIN', 'PROGRAMMER', 'VIEWER'] as const;
const KINDS = ['CLIENT', 'VENDOR', 'BOTH'] as const;
type Kind = (typeof KINDS)[number];
/** A company works as a client (projects pick it) and/or a vendor (projects add it) (issue #134). */
export const isClient = (kind: Kind) => kind === 'CLIENT' || kind === 'BOTH';
export const isVendor = (kind: Kind) => kind === 'VENDOR' || kind === 'BOTH';
/** The kinds that count as a client or as a vendor, for queries. */
export const CLIENT_KINDS: Kind[] = ['CLIENT', 'BOTH'];
export const VENDOR_KINDS: Kind[] = ['VENDOR', 'BOTH'];

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const companySchema = z
  .object({
    kind: z.enum(KINDS),
    name: z.string().trim().min(1).max(120),
    /** Vendors: vendor ID on links (vid=…). */
    code: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{1,40}$/, 'Letters, digits, _ or - only')
      .nullish()
      .or(z.literal('').transform(() => null)),
    contactName: optionalText(120),
    /** Clients (ADR 0089): who runs this client's projects; shown and filtered in Reports. */
    projectManager: optionalText(120),
    /** Clients (ADR 0089): a team member marked as a sales person on Users & permissions. */
    salesPersonId: z
      .string()
      .trim()
      .max(64)
      .nullish()
      .transform((v) => (v ? v : null)),
    email: z
      .string()
      .trim()
      .max(200)
      .email('Enter a valid email address')
      .nullish()
      .or(z.literal('').transform(() => null)),
    phone: optionalText(40),
    website: optionalText(CONTACT_LIMITS.websiteMax),
    address: optionalText(CONTACT_LIMITS.addressMax),
    country: optionalText(80),
    notes: optionalText(CONTACT_LIMITS.notesMax),
    /** Company logo (Kunal 2026-12-31): PNG, JPEG or WebP data URL, 200 KB at most; empty or null removes it. */
    logo: logoDataUrl
      .nullish()
      .or(z.literal('').transform(() => null))
      .transform((v) => v ?? null),
    /** Vendors: redirect end link per outcome status. */
    staticUrls: statusMap(URL_TEMPLATE).prefault({}),
    statusWords: statusMap(z.string().min(1).max(60)).prefault({}),
    uidParam: z
      .string()
      .trim()
      .regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/, 'Letters, digits or _ only, starting with a letter (e.g. uid, pid, rid)')
      .nullish()
      .or(z.literal('').transform(() => null)),
  })
  .superRefine((v, ctx) => {
    if (isVendor(v.kind) && !v.code)
      ctx.addIssue({ code: 'custom', path: ['code'], message: 'A vendor needs a vendor ID (used on links as vid=…)' });
    // Same checks as the Companies form (feedback 2026-12-19, issue #134): name and contact format, email,
    // website, and a phone number that is digits only and valid for its country. The form also makes the
    // contact fields required; the API keeps them optional for integrations that know only a name.
    const errors = checkCompanyContact(v, API_REQUIRED_FIELDS);
    for (const [path, message] of Object.entries(errors)) ctx.addIssue({ code: 'custom', path: [path], message });
  })
  .transform((v) => {
    // Stored the same way whatever was typed: the country's English name and the international number.
    const country = findCountry(v.country);
    const phone = v.phone ? checkPhone(v.phone, v.country) : null;
    return { ...v, country: country ? country.name : v.country, phone: phone?.ok ? phone.value : v.phone };
  });

/**
 * The organization's company list (Companies page, 2026-12-16): clients with their details, and
 * vendors with their redirect end links. Projects choose their client from it and vendors are added
 * to projects from it, so names and links are typed once.
 */
export class CompaniesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private static present(c: Company) {
    const { tenantId: _t, deletedAt: _d, ...rest } = c;
    return rest;
  }

  /** `?kind=CLIENT` lists every company that is a client (including BOTH), `?kind=VENDOR` every vendor. */
  async list(user: AuthUser, kind: unknown) {
    const k = typeof kind === 'string' && (KINDS as readonly string[]).includes(kind) ? (kind as Kind) : undefined;
    const kinds = k === 'CLIENT' ? CLIENT_KINDS : k === 'VENDOR' ? VENDOR_KINDS : k ? [k] : undefined;
    const rows = await this.prisma.company.findMany({
      where: { tenantId: user.tenantId, deletedAt: null, ...(kinds ? { kind: { in: kinds } } : {}) },
      orderBy: { name: 'asc' },
    });
    return rows.map(CompaniesController.present);
  }

  private async own(user: AuthUser, id: string) {
    const c = await this.prisma.company.findFirst({ where: { id, tenantId: user.tenantId, deletedAt: null } });
    if (!c) throw new NotFoundException('Company not found');
    return c;
  }

  /** One list (issue #134): names are unique across all companies, vendor IDs across all vendors. */
  private async assertFree(user: AuthUser, input: z.infer<typeof companySchema>, id?: string) {
    const others = await this.prisma.company.findMany({
      where: { tenantId: user.tenantId, deletedAt: null, ...(id ? { NOT: { id } } : {}) },
      select: { name: true, code: true, kind: true },
    });
    if (others.some((c) => c.name.toLowerCase() === input.name.toLowerCase()))
      throw new ConflictException('A company with that name is already in the list');
    if (isVendor(input.kind) && input.code && others.some((c) => isVendor(c.kind) && c.code?.toLowerCase() === input.code!.toLowerCase()))
      throw new ConflictException('Another vendor already uses that vendor ID');
  }

  /** ADR 0089: the sales person must be a member of this organization marked as a sales person. */
  private async assertSalesPerson(user: AuthUser, input: z.infer<typeof companySchema>, before?: Company) {
    if (!input.salesPersonId || !isClient(input.kind) || input.salesPersonId === before?.salesPersonId) return;
    const member = await this.prisma.user.findFirst({
      where: { id: input.salesPersonId, tenantId: user.tenantId, salesPerson: true, disabledAt: null },
      select: { id: true },
    });
    if (!member)
      throw new BadRequestException('Choose a sales person from the list (members marked as sales person on Users & permissions)');
  }

  /**
   * ADR 0089: names for the client form. `salesPeople` = members marked as sales person (the Sales person list);
   * `members` = every enabled studio member's name, suggested for Project manager.
   */
  async people(user: AuthUser) {
    const rows = await this.prisma.user.findMany({
      where: { tenantId: user.tenantId, disabledAt: null, role: { in: ['ADMIN', 'PROGRAMMER'] } },
      select: { id: true, name: true, salesPerson: true },
      orderBy: { name: 'asc' },
    });
    return {
      salesPeople: rows.filter((r) => r.salesPerson).map((r) => ({ id: r.id, name: r.name })),
      members: rows.map((r) => r.name),
    };
  }

  private static data(input: z.infer<typeof companySchema>) {
    const vendor = isVendor(input.kind);
    const client = isClient(input.kind);
    return {
      ...input,
      projectManager: client ? (input.projectManager ?? null) : null,
      salesPersonId: client ? (input.salesPersonId ?? null) : null,
      code: vendor ? (input.code ?? null) : null,
      uidParam: vendor ? (input.uidParam ?? null) : null,
      staticUrls: (vendor ? input.staticUrls : {}) as Prisma.InputJsonValue,
      statusWords: (vendor ? input.statusWords : {}) as Prisma.InputJsonValue,
    };
  }

  async create(user: AuthUser, body: unknown) {
    const input = parseBody(companySchema, body);
    await this.assertFree(user, input);
    await this.assertSalesPerson(user, input);
    const c = await this.prisma.company.create({ data: { ...CompaniesController.data(input), tenantId: user.tenantId } });
    await this.audit.record(user, 'company.create', 'company', c.id, { kind: c.kind, name: c.name });
    return CompaniesController.present(c);
  }

  async get(user: AuthUser, id: string) {
    return CompaniesController.present(await this.own(user, id));
  }

  async update(user: AuthUser, id: string, body: unknown) {
    const before = await this.own(user, id);
    // The type can change (a client that also supplies sample becomes BOTH); it stays when not sent.
    const sent = body && typeof body === 'object' ? (body as { kind?: unknown }) : {};
    const input = parseBody(companySchema, { ...(body as object), kind: sent.kind ?? before.kind });
    await this.assertFree(user, input, id);
    await this.assertSalesPerson(user, input, before);
    const c = await this.prisma.company.update({ where: { id }, data: CompaniesController.data(input) });
    // Projects show the client's name: keep them in step when it is renamed.
    if (isClient(c.kind) && c.name !== before.name)
      await this.prisma.project.updateMany({ where: { tenantId: user.tenantId, clientId: id }, data: { client: c.name } });
    await this.audit.record(user, 'company.update', 'company', id, { kind: c.kind, name: c.name, before: before.name });
    return CompaniesController.present(c);
  }

  /** Soft delete: it leaves the list; projects and vendors made from it keep their copies. */
  async remove(user: AuthUser, id: string) {
    const c = await this.own(user, id);
    await this.prisma.company.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.record(user, 'company.delete', 'company', id, { kind: c.kind, name: c.name });
  }
}

/** Express routes of CompaniesController (mounted by src/http/app.ts). */
export function companiesControllerRoutes(r: Router, c: CompaniesController, kit: RouteKit) {
  r.get(
    '/api/companies',
    ...kit.route({ controller: 'CompaniesController', handler: 'list', method: 'get', roles: [...READERS] }, (req) =>
      c.list(req.user as AuthUser, req.query.kind),
    ),
  );
  r.post(
    '/api/companies',
    ...kit.route(
      { controller: 'CompaniesController', handler: 'create', method: 'post', roles: [...CAN_EDIT], throttle: { limit: 60, ttl: 60_000 } },
      (req) => c.create(req.user as AuthUser, req.body),
    ),
  );
  r.get(
    '/api/companies/people',
    ...kit.route({ controller: 'CompaniesController', handler: 'people', method: 'get', roles: [...CAN_EDIT] }, (req) =>
      c.people(req.user as AuthUser),
    ),
  );
  r.get(
    '/api/companies/:id',
    ...kit.route({ controller: 'CompaniesController', handler: 'get', method: 'get', roles: [...READERS] }, (req) =>
      c.get(req.user as AuthUser, req.params.id),
    ),
  );
  r.put(
    '/api/companies/:id',
    ...kit.route(
      { controller: 'CompaniesController', handler: 'update', method: 'put', roles: [...CAN_EDIT], throttle: { limit: 60, ttl: 60_000 } },
      (req) => c.update(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.delete(
    '/api/companies/:id',
    ...kit.route(
      {
        controller: 'CompaniesController',
        handler: 'remove',
        method: 'delete',
        status: 204,
        roles: [...CAN_EDIT],
        throttle: { limit: 60, ttl: 60_000 },
      },
      (req) => c.remove(req.user as AuthUser, req.params.id),
    ),
  );
}
