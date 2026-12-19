import { ConflictException, NotFoundException } from '../http/errors';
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
import { VENDOR_REQUIRED_FIELDS, checkCompanyContact, checkPhone, findCountry } from '@zapx/survey-schema';

const READERS = ['ADMIN', 'PROGRAMMER', 'VIEWER'] as const;
const KINDS = ['CLIENT', 'VENDOR'] as const;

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
    email: z
      .string()
      .trim()
      .max(200)
      .email('Enter a valid email address')
      .nullish()
      .or(z.literal('').transform(() => null)),
    phone: optionalText(40),
    website: optionalText(300),
    address: optionalText(500),
    country: optionalText(80),
    notes: optionalText(2000),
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
    if (v.kind === 'VENDOR' && !v.code)
      ctx.addIssue({ code: 'custom', path: ['code'], message: 'A vendor needs a vendor ID (used on links as vid=…)' });
    // Same checks as the Companies form (feedback 2026-12-19): name and contact format, email, and a
    // phone number that is digits only and valid for its country. The form also makes every client
    // field required; the API keeps them optional for integrations that know only a name.
    const errors = checkCompanyContact(v, VENDOR_REQUIRED_FIELDS);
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

  async list(user: AuthUser, kind: unknown) {
    const k = typeof kind === 'string' && (KINDS as readonly string[]).includes(kind) ? (kind as (typeof KINDS)[number]) : undefined;
    const rows = await this.prisma.company.findMany({
      where: { tenantId: user.tenantId, deletedAt: null, ...(k ? { kind: k } : {}) },
      orderBy: { name: 'asc' },
    });
    return rows.map(CompaniesController.present);
  }

  private async own(user: AuthUser, id: string) {
    const c = await this.prisma.company.findFirst({ where: { id, tenantId: user.tenantId, deletedAt: null } });
    if (!c) throw new NotFoundException('Company not found');
    return c;
  }

  private async assertFree(user: AuthUser, input: z.infer<typeof companySchema>, id?: string) {
    const same = await this.prisma.company.findMany({
      where: { tenantId: user.tenantId, kind: input.kind, deletedAt: null, ...(id ? { NOT: { id } } : {}) },
      select: { name: true, code: true },
    });
    if (same.some((c) => c.name.toLowerCase() === input.name.toLowerCase()))
      throw new ConflictException(`A ${input.kind === 'CLIENT' ? 'client' : 'vendor'} with that name is already in the list`);
    if (input.code && same.some((c) => c.code?.toLowerCase() === input.code!.toLowerCase()))
      throw new ConflictException('Another vendor already uses that vendor ID');
  }

  private static data(input: z.infer<typeof companySchema>) {
    return {
      ...input,
      code: input.kind === 'VENDOR' ? (input.code ?? null) : null,
      uidParam: input.kind === 'VENDOR' ? (input.uidParam ?? null) : null,
      staticUrls: (input.kind === 'VENDOR' ? input.staticUrls : {}) as Prisma.InputJsonValue,
      statusWords: (input.kind === 'VENDOR' ? input.statusWords : {}) as Prisma.InputJsonValue,
    };
  }

  async create(user: AuthUser, body: unknown) {
    const input = parseBody(companySchema, body);
    await this.assertFree(user, input);
    const c = await this.prisma.company.create({ data: { ...CompaniesController.data(input), tenantId: user.tenantId } });
    await this.audit.record(user, 'company.create', 'company', c.id, { kind: c.kind, name: c.name });
    return CompaniesController.present(c);
  }

  async get(user: AuthUser, id: string) {
    return CompaniesController.present(await this.own(user, id));
  }

  async update(user: AuthUser, id: string, body: unknown) {
    const before = await this.own(user, id);
    const input = parseBody(companySchema, { ...(body as object), kind: before.kind });
    await this.assertFree(user, input, id);
    const c = await this.prisma.company.update({ where: { id }, data: CompaniesController.data(input) });
    // Projects show the client's name: keep them in step when it is renamed.
    if (c.kind === 'CLIENT' && c.name !== before.name)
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
