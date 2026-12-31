import { ForbiddenException, NotFoundException, UnprocessableEntityException } from '../http/errors';
import type { Router } from 'express';
import type { RouteKit } from '../http/routes';
import { z } from 'zod';
import type { Prisma } from '@zapx/db';
import {
  SECURITY_CHECKS,
  SECURITY_KEYS,
  SECURITY_LEVEL_LABEL,
  SECURITY_SETUP_LINK,
  securitySetupLink,
  readSecurityLayer,
  resolveSecurity,
  type SecurityLayer,
  type SecuritySetup,
  unavailableSecurity,
} from '@zapx/quality-core';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { type AccessService } from '../common/access.service';
import { parseBody } from '../common/validation';
import type { AuthUser } from '../auth/auth.types';
import { CAN_EDIT } from '../auth/decorators';
import { type EntrySecurity } from './entry-security';
import { VENDOR_KINDS } from '../companies/companies.controller';
import { assertNotArchived } from '../surveys/archived';

/** A level's choices as sent by the studio: true = on, false = off, null or missing = inherit. */
const layerSchema = z
  .object(Object.fromEntries(SECURITY_KEYS.map((k) => [k, z.boolean().nullish()])) as Record<string, z.ZodType>)
  .strict();

function toLayer(body: unknown): SecurityLayer {
  return readSecurityLayer(parseBody(layerSchema, body));
}

/**
 * What the studio needs to draw the checks: labels, what each does, and which checks cannot be used yet
 * because their setup is missing (with the reason and where to set it up).
 */
function catalog(setup: SecuritySetup) {
  return {
    checks: SECURITY_CHECKS,
    levels: SECURITY_LEVEL_LABEL,
    ipinfo: setup.ipinfo && !setup.externalBlocked,
    unavailable: unavailableSecurity(setup),
    setupLink: SECURITY_SETUP_LINK,
    /** Where each check's missing setup is done (camera checks: the plan, ADR 0088). */
    setupLinks: Object.fromEntries(SECURITY_KEYS.map((k) => [k, securitySetupLink(k)])),
  };
}

/**
 * A check whose setup is missing cannot be turned on (422). A check that was already on before the setup
 * was removed may stay saved (it counts as off at entry until the setup is back), so other changes still save.
 */
function refuseUnavailable(before: SecurityLayer, after: SecurityLayer, setup: SecuritySetup) {
  const missing = unavailableSecurity(setup);
  const blocked = SECURITY_CHECKS.filter((c) => after[c.key] === true && before[c.key] !== true && missing[c.key]);
  if (blocked.length) {
    throw new UnprocessableEntityException(blocked.map((c) => `${c.label} cannot be turned on yet: ${missing[c.key]}`).join(' '));
  }
}

/** What changed between two layers, for the audit log: {key: {before, after}} with "inherit" for missing. */
function changes(before: SecurityLayer, after: SecurityLayer) {
  const out: Record<string, { before: boolean | 'inherit'; after: boolean | 'inherit' }> = {};
  for (const k of SECURITY_KEYS) {
    if (before[k] !== after[k]) out[k] = { before: before[k] ?? 'inherit', after: after[k] ?? 'inherit' };
  }
  return out;
}

/**
 * Security checks at survey entry (ADR 0075): organization defaults (Settings > Security checks), vendor
 * company (Companies), survey and vendor-on-survey levels (survey > Vendors & redirects). Every save is
 * written to the audit log with what changed.
 */
export class SecurityController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
    private readonly entry: EntrySecurity,
  ) {}

  // ---- Organization defaults ------------------------------------------------------------------

  async organization(user: AuthUser) {
    const t = await this.tenant(user);
    return { ...catalog(this.entry.setup(t)), layer: readSecurityLayer(t.securityDefaults) };
  }

  async saveOrganization(user: AuthUser, body: unknown) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Only administrators can change the security defaults');
    const layer = toLayer(body);
    const t = await this.tenant(user);
    const setup = this.entry.setup(t);
    const before = readSecurityLayer(t.securityDefaults);
    refuseUnavailable(before, layer, setup);
    await this.prisma.tenant.update({ where: { id: user.tenantId }, data: { securityDefaults: layer as Prisma.InputJsonValue } });
    await this.audit.record(user, 'organization.security', 'tenant', user.tenantId, { changes: changes(before, layer) });
    return { ...catalog(setup), layer };
  }

  private tenant(user: AuthUser) {
    return this.prisma.tenant.findUniqueOrThrow({
      where: { id: user.tenantId },
      select: { securityDefaults: true, blockExternalProcessors: true, plan: true, featureOverrides: true },
    });
  }

  // ---- Vendor company -----------------------------------------------------------------------------

  private async company(user: AuthUser, id: string) {
    const c = await this.prisma.company.findFirst({ where: { id, tenantId: user.tenantId, deletedAt: null, kind: { in: VENDOR_KINDS } } });
    if (!c) throw new NotFoundException('Vendor company not found');
    return c;
  }

  async companySecurity(user: AuthUser, id: string) {
    const c = await this.company(user, id);
    const t = await this.tenant(user);
    const setup = this.entry.setup(t);
    return {
      ...catalog(setup),
      organization: readSecurityLayer(t.securityDefaults),
      layer: readSecurityLayer(c.security),
      effective: resolveSecurity({ company: c.security, organization: t.securityDefaults }, setup),
    };
  }

  async saveCompany(user: AuthUser, id: string, body: unknown) {
    const c = await this.company(user, id);
    const layer = toLayer(body);
    refuseUnavailable(readSecurityLayer(c.security), layer, await this.entry.setupFor(user.tenantId));
    await this.prisma.company.update({ where: { id }, data: { security: layer as Prisma.InputJsonValue } });
    await this.audit.record(user, 'company.security', 'company', id, {
      name: c.name,
      changes: changes(readSecurityLayer(c.security), layer),
    });
    return this.companySecurity(user, id);
  }

  // ---- Survey and vendors on the survey -------------------------------------------------------------

  private async survey(user: AuthUser, id: string) {
    const s = await this.prisma.survey.findFirst({ where: { id, deletedAt: null, ...this.access.surveys(user) } });
    if (!s) throw new NotFoundException('Survey not found');
    assertNotArchived(s);
    return s;
  }

  async surveySecurity(user: AuthUser, id: string) {
    const s = await this.survey(user, id);
    const [t, vendors] = await Promise.all([
      this.tenant(user),
      this.prisma.vendor.findMany({
        where: { projectId: s.projectId, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        select: { id: true, name: true, code: true, companyId: true, security: true, requireSignedEntry: true },
      }),
    ]);
    const companyIds = [...new Set(vendors.map((v) => v.companyId).filter((x): x is string => !!x))];
    const companies = companyIds.length
      ? await this.prisma.company.findMany({
          where: { id: { in: companyIds }, tenantId: user.tenantId },
          select: { id: true, name: true, security: true },
        })
      : [];
    const byId = new Map(companies.map((c) => [c.id, c]));
    const setup = this.entry.setup(t);
    return {
      ...catalog(setup),
      organization: readSecurityLayer(t.securityDefaults),
      layer: readSecurityLayer(s.security),
      /** Respondents of the open link (no vendor). */
      effective: resolveSecurity({ survey: s.security, organization: t.securityDefaults }, setup),
      vendors: vendors.map((v) => {
        const company = v.companyId ? byId.get(v.companyId) : undefined;
        return {
          id: v.id,
          name: v.name,
          code: v.code,
          requireSignedEntry: v.requireSignedEntry,
          company: company ? { id: company.id, name: company.name, layer: readSecurityLayer(company.security) } : null,
          layer: readSecurityLayer(v.security),
          effective: resolveSecurity(
            {
              vendor: v.security,
              survey: s.security,
              company: company?.security,
              organization: t.securityDefaults,
            },
            setup,
          ),
        };
      }),
    };
  }

  async saveSurvey(user: AuthUser, id: string, body: unknown) {
    const s = await this.survey(user, id);
    const layer = toLayer(body);
    refuseUnavailable(readSecurityLayer(s.security), layer, await this.entry.setupFor(user.tenantId));
    await this.prisma.survey.update({ where: { id }, data: { security: layer as Prisma.InputJsonValue } });
    await this.audit.record(user, 'survey.security', 'survey', id, { changes: changes(readSecurityLayer(s.security), layer) });
    return this.surveySecurity(user, id);
  }

  async saveVendor(user: AuthUser, id: string, body: unknown) {
    const v = await this.prisma.vendor.findFirst({ where: { id, deletedAt: null, ...this.access.vendors(user) } });
    if (!v) throw new NotFoundException('Vendor not found');
    const layer = toLayer(body);
    refuseUnavailable(readSecurityLayer(v.security), layer, await this.entry.setupFor(user.tenantId));
    await this.prisma.vendor.update({ where: { id }, data: { security: layer as Prisma.InputJsonValue } });
    await this.audit.record(user, 'vendor.security', 'vendor', id, {
      code: v.code,
      changes: changes(readSecurityLayer(v.security), layer),
    });
    const s = await this.prisma.survey.findFirst({ where: { projectId: v.projectId, deletedAt: null }, select: { id: true } });
    return s ? this.surveySecurity(user, s.id) : { layer };
  }
}

/** Express routes of SecurityController (mounted by src/http/app.ts). */
export function securityControllerRoutes(r: Router, c: SecurityController, kit: RouteKit) {
  r.get(
    '/api/organization/security',
    ...kit.route({ controller: 'SecurityController', handler: 'organization', method: 'get' }, (req) =>
      c.organization(req.user as AuthUser),
    ),
  );
  r.put(
    '/api/organization/security',
    ...kit.route({ controller: 'SecurityController', handler: 'saveOrganization', method: 'put' }, (req) =>
      c.saveOrganization(req.user as AuthUser, req.body),
    ),
  );
  r.get(
    '/api/companies/:id/security',
    ...kit.route({ controller: 'SecurityController', handler: 'companySecurity', method: 'get' }, (req) =>
      c.companySecurity(req.user as AuthUser, req.params.id),
    ),
  );
  r.put(
    '/api/companies/:id/security',
    ...kit.route({ controller: 'SecurityController', handler: 'saveCompany', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.saveCompany(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.get(
    '/api/surveys/:id/security',
    ...kit.route({ controller: 'SecurityController', handler: 'surveySecurity', method: 'get' }, (req) =>
      c.surveySecurity(req.user as AuthUser, req.params.id),
    ),
  );
  r.put(
    '/api/surveys/:id/security',
    ...kit.route({ controller: 'SecurityController', handler: 'saveSurvey', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.saveSurvey(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.put(
    '/api/vendors/:id/security',
    ...kit.route({ controller: 'SecurityController', handler: 'saveVendor', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.saveVendor(req.user as AuthUser, req.params.id, req.body),
    ),
  );
}
