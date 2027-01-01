import { ConflictException, NotFoundException, UnprocessableEntityException } from '../http/errors';
import { readOffers, vendorCompanyGaps, vendorOfferRowSchema, vendorOfferSchema } from '@zapx/survey-schema';
import type { Router } from 'express';
import type { RouteKit } from '../http/routes';
import { randomBytes } from 'node:crypto';
import { REDIRECT_PRESETS, REDIRECT_STATUSES, isAllowedReturnUrl } from '@zapx/redirect-core';
import { z } from 'zod';
import type { Prisma, Vendor } from '@zapx/db';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { type AccessService } from '../common/access.service';
import { parseBody } from '../common/validation';
import type { AuthUser, RoleName } from '../auth/auth.types';
import { CAN_EDIT } from '../auth/decorators';
import { type RedirectService } from '../integrations/redirect.service';
import { type SecretBox } from '../platform/secret-box';
import { URL_TEMPLATE, countryRulesSchema, statusMap } from '../integrations/integration-config';
import { addVendorToSurveyCountries } from '../surveys/survey-countries';
import { VENDOR_STATUSES, vendorStatus } from './vendor-status';

const httpsBase = z
  .string()
  .max(500)
  .url()
  .refine((v) => /^https:\/\//i.test(v) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(v), 'Use an https:// URL')
  .transform((v) => v.replace(/\/+$/, ''));

const vendorSchema = z
  .object({
    name: z.string().min(1).max(120),
    code: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Letters, digits, _ or - only'),
    integration: z.enum(['DIRECT', 'PROJEXA', 'SAMPLEON']).default('DIRECT'),
    redirectMode: z.enum(['STATIC', 'DYNAMIC', 'HYBRID']).default('STATIC'),
    staticUrls: statusMap(URL_TEMPLATE).prefault({}),
    statusWords: statusMap(z.string().min(1).max(60)).prefault({}),
    countryRedirects: countryRulesSchema.prefault({}),
    dynamicAllowedHosts: z
      .array(z.string().regex(/^[A-Za-z0-9.-]{1,253}$/, 'Host names only, e.g. example.com'))
      .max(20)
      .default([]),
    dynamicParam: z
      .string()
      .regex(/^[A-Za-z0-9_]{1,40}$/)
      .default('rurl'),
    /**
     * Name of the respondent id parameter that ends the vendor's links (market research standard:
     * the last variable carries the respondent id), e.g. uid, pid, rid, psid. Default uid.
     */
    uidParam: z
      .string()
      .trim()
      .regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/, 'Letters, digits or _ only, starting with a letter (e.g. uid, pid, rid)')
      .default('uid'),
    /**
     * The panel's own placeholder for its respondent id (e.g. [%RID%], #PID#, {{panelist_id}}): the
     * vendor's links end with `uid=<placeholder>` so the panel sees where its id goes (ADR 0067).
     */
    uidMacro: z
      .string()
      .trim()
      .max(60)
      .regex(/^[^\s&=?]*$/, 'No spaces, &, = or ? in the placeholder')
      .nullish()
      .transform((v) => v || null),
    requireSignedEntry: z.boolean().default(false),
    signRedirects: z.boolean().default(false),
    callbackUrl: URL_TEMPLATE.nullable().default(null),
    callbackStatuses: z.array(z.enum(REDIRECT_STATUSES)).max(8).default([]),
    callbackMaxAttempts: z.number().int().min(1).max(10).default(6),
    partnerBaseUrl: httpsBase.nullable().default(null),
    /** Write-only. Omit to keep the stored secret, null to remove it. */
    partnerSecret: z.string().min(8).max(500).nullable().optional(),
    partnerS2s: z.boolean().default(true),
    presetId: z.string().optional(),
    /** The vendor company (Companies page) this vendor was added from. */
    companyId: z.string().min(1).max(64).nullish(),
    /** The vendor's offer on this survey (ADR 0086). Omit on update to keep what is stored. */
    contactPerson: z.string().trim().max(120).nullish(),
    offers: z.array(vendorOfferRowSchema).max(100).optional(),
    offerNotes: z.string().trim().max(2000).nullish(),
  })
  .superRefine((v, ctx) => {
    if (v.offers) {
      const dup = v.offers.find((o, i) => v.offers!.findIndex((x) => x.country === o.country) !== i);
      if (dup) ctx.addIssue({ code: 'custom', path: ['offers'], message: `${dup.country || 'All countries'} is listed twice` });
    }
    if (v.uidParam !== 'uid' && RESERVED_PARAMS.includes(v.uidParam))
      ctx.addIssue({ code: 'custom', path: ['uidParam'], message: `${v.uidParam} is used by SampCode links; choose another name` });
    if (v.uidParam === v.dynamicParam)
      ctx.addIssue({ code: 'custom', path: ['uidParam'], message: 'The respondent id and the return URL need different names' });
    if (v.integration !== 'DIRECT' && !v.partnerBaseUrl)
      ctx.addIssue({
        code: 'custom',
        path: ['partnerBaseUrl'],
        message: `${{ PROJEXA: 'SampTrek', SAMPLEON: 'SampAudience' }[v.integration] ?? v.integration} needs its base URL`,
      });
  });

const statusSchema = z.object({ status: z.enum(VENDOR_STATUSES) });

const orderSchema = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(500) });

const previewSchema = z.object({
  status: z.enum(REDIRECT_STATUSES),
  uid: z.string().max(200).default('TEST123'),
  country: z.string().max(10).optional(),
  returnUrl: z.string().max(2000).optional(),
});

const RESERVED_PARAMS = ['vid', 'uid', 'cc', 'sig', 'exp', 'test', 'tsig', 'tk', 'lang'];

/** Roles that receive the vendor's shared secret. A super admin also receives it (see seesVendorSecret). */
export const SEES_VENDOR_SECRET: RoleName[] = ['ADMIN'];

/**
 * Administrators and the super admin see the vendor's shared secret (Kunal's decisions, 2026-11-05):
 * a super admin sees it whatever their role in the organization. API keys never act as super admin.
 */
export function seesVendorSecret(user: Pick<AuthUser, 'role' | 'superAdmin' | 'apiKeyId'>): boolean {
  return SEES_VENDOR_SECRET.includes(user.role) || (!!user.superAdmin && !user.apiKeyId);
}

/**
 * What the studio sees: never the encrypted partner secret, only whether one is set. The shared
 * secret signs entry links, redirects and callbacks and authenticates the vendor API, so only
 * administrators and the super admin receive it; programmers and viewers get the rest of the vendor
 * without it.
 */
export function presentVendor(v: Vendor, user: Pick<AuthUser, 'role' | 'superAdmin' | 'apiKeyId'>) {
  const { partnerSecretEnc, secret, ...rest } = v;
  return {
    ...rest,
    status: vendorStatus(v),
    offers: readOffers(v.offers),
    ...(seesVendorSecret(user) ? { secret } : {}),
    partnerSecretSet: !!partnerSecretEnc,
  };
}

/** Card order: vendors with a position first (by position), then the rest oldest first. */
export function sortVendors<T extends { sortOrder: number | null; createdAt: Date }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) || a.createdAt.getTime() - b.createdAt.getTime(),
  );
}

/** Sample vendors, their redirect and callback configuration and redirect QA (preview). */
export class VendorsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redirects: RedirectService,
    private readonly box: SecretBox,
    private readonly access: AccessService,
  ) {}

  private async own(user: AuthUser, id: string): Promise<Vendor> {
    const v = await this.prisma.vendor.findFirst({ where: { id, ...this.access.vendors(user) } });
    if (!v) throw new NotFoundException('Vendor not found');
    return v;
  }

  /**
   * A removed vendor record may be taken back by the same vendor: the same Companies entry, a record made
   * before vendors were linked to the Companies page, or one whose Companies entry was deleted since (the
   * vendor was registered again). A different live Companies vendor can't take over its vendor ID.
   */
  private async mayRestore(user: AuthUser, removed: Vendor, companyId: string | null): Promise<boolean> {
    if (removed.companyId === companyId || !removed.companyId) return true;
    const oldCompany = await this.prisma.company.findFirst({ where: { id: removed.companyId, tenantId: user.tenantId, deletedAt: null } });
    return !oldCompany;
  }

  private toData(input: z.infer<typeof vendorSchema>) {
    const preset = REDIRECT_PRESETS.find((p) => p.id === input.presetId);
    const { presetId: _presetId, partnerSecret, contactPerson, offers, offerNotes, ...rest } = input;
    const merged = preset
      ? { ...rest, staticUrls: { ...preset.staticUrls, ...input.staticUrls }, statusWords: { ...preset.statusWords, ...input.statusWords } }
      : rest;
    if (RESERVED_PARAMS.includes(merged.dynamicParam)) merged.dynamicParam = 'rurl';
    return {
      ...merged,
      staticUrls: merged.staticUrls as Prisma.InputJsonValue,
      statusWords: merged.statusWords as Prisma.InputJsonValue,
      countryRedirects: merged.countryRedirects as Prisma.InputJsonValue,
      ...(contactPerson === undefined ? {} : { contactPerson: contactPerson || null }),
      ...(offerNotes === undefined ? {} : { offerNotes: offerNotes || null }),
      ...(offers === undefined ? {} : { offers: offers as unknown as Prisma.InputJsonValue }),
      ...(partnerSecret === undefined ? {} : { partnerSecretEnc: partnerSecret === null ? null : this.box.seal(partnerSecret) }),
    };
  }

  private static summary(v: Vendor) {
    return {
      integration: v.integration,
      mode: v.redirectMode,
      staticUrls: v.staticUrls,
      statusWords: v.statusWords,
      countryRedirects: v.countryRedirects,
      callbackUrl: v.callbackUrl,
      callbackStatuses: v.callbackStatuses,
      partnerBaseUrl: v.partnerBaseUrl,
      partnerSecretSet: !!v.partnerSecretEnc,
    };
  }

  presets() {
    return REDIRECT_PRESETS;
  }

  async list(user: AuthUser, projectId: string) {
    const rows = await this.prisma.vendor.findMany({
      where: { projectId, ...this.access.vendors(user) },
      orderBy: { createdAt: 'asc' },
    });
    return sortVendors(rows).map((v) => presentVendor(v, user));
  }

  async create(user: AuthUser, projectId: string, body: unknown) {
    const project = await this.prisma.project.findFirst({ where: { id: projectId, ...this.access.projects(user) } });
    if (!project) throw new NotFoundException('Project not found');
    const data = this.toData(parseBody(vendorSchema, body));
    if (data.companyId) {
      const company = await this.prisma.company.findFirst({
        where: { id: data.companyId, tenantId: user.tenantId, kind: { in: ['VENDOR', 'BOTH'] }, deletedAt: null },
      });
      if (!company) throw new NotFoundException('That vendor is not in your company list');
      // Kunal 2026-12-30: a vendor's details are typed once, when it is registered on the Companies page.
      // One that still lacks any of them cannot be added to a survey until it is completed there.
      const gaps = vendorCompanyGaps({ ...company, staticUrls: (company.staticUrls ?? {}) as Record<string, string> });
      if (gaps.length)
        throw new UnprocessableEntityException(
          `${company.name}'s details are not complete on the Companies page. Add: ${gaps.join(', ')}.`,
        );
      // ADR 0086: the vendor's contact person for this survey; the company's contact person unless another is named.
      if (!data.contactPerson) data.contactPerson = company.contactName ?? null;
    }
    const taken = await this.prisma.vendor.findUnique({ where: { projectId_code: { projectId, code: data.code } } });
    // Kunal 2027-01-01: a vendor removed from a survey can be added again. Removing only soft-deletes the record
    // (links and history are kept), so the old record comes back with the same vendor ID and the new details/offer.
    if (taken?.deletedAt && (await this.mayRestore(user, taken, data.companyId ?? null))) {
      const vendor = await this.prisma.vendor.update({
        where: { id: taken.id },
        data: { ...data, companyId: data.companyId ?? null, deletedAt: null, status: null, statusChangedAt: new Date() },
      });
      await addVendorToSurveyCountries(this.prisma, user.tenantId, projectId, vendor.id);
      await this.audit.record(user, 'vendor.restore', 'vendor', vendor.id, {
        code: vendor.code,
        ...VendorsController.summary(vendor),
        contactPerson: vendor.contactPerson,
        offers: vendor.offers,
      });
      return presentVendor(vendor, user);
    }
    if (taken) {
      throw new ConflictException(
        taken.deletedAt
          ? 'That vendor ID belonged to another vendor that was removed from this survey. Give this vendor a different vendor ID on the Companies page.'
          : 'That vendor ID is already used in this project',
      );
    }
    const last = await this.prisma.vendor.findFirst({ where: { projectId, sortOrder: { not: null } }, orderBy: { sortOrder: 'desc' } });
    const vendor = await this.prisma.vendor.create({
      data: {
        ...data,
        tenantId: user.tenantId,
        projectId,
        secret: randomBytes(32).toString('hex'),
        ...(last?.sortOrder != null ? { sortOrder: last.sortOrder + 1 } : {}),
      },
    });
    await addVendorToSurveyCountries(this.prisma, user.tenantId, projectId, vendor.id);
    await this.audit.record(user, 'vendor.create', 'vendor', vendor.id, {
      code: vendor.code,
      ...VendorsController.summary(vendor),
      contactPerson: vendor.contactPerson,
      offers: vendor.offers,
    });
    return presentVendor(vendor, user);
  }

  async get(user: AuthUser, id: string) {
    return presentVendor(await this.own(user, id), user);
  }

  async update(user: AuthUser, id: string, body: unknown) {
    const before = await this.own(user, id);
    // The company link is set when the vendor is added and does not change afterwards.
    const { companyId: _companyId, ...data } = this.toData(parseBody(vendorSchema, body));
    if (data.code !== before.code) {
      const taken = await this.prisma.vendor.findUnique({ where: { projectId_code: { projectId: before.projectId, code: data.code } } });
      if (taken) throw new ConflictException('That vendor ID is already used in this project');
    }
    const vendor = await this.prisma.vendor.update({ where: { id }, data });
    await this.audit.record(user, 'vendor.update', 'vendor', id, {
      before: VendorsController.summary(before),
      after: VendorsController.summary(vendor),
    });
    return presentVendor(vendor, user);
  }

  /** Soft delete: links stop working, history (responses, redirects, callbacks) is kept. */
  async remove(user: AuthUser, id: string) {
    await this.own(user, id);
    await this.prisma.vendor.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.record(user, 'vendor.delete', 'vendor', id);
  }

  /**
   * Active / Hold / Closed (ADR 0067). Hold and Closed turn new respondents from this vendor away at
   * entry; respondents already in the survey can finish. Active lets them in again.
   */
  async setStatus(user: AuthUser, id: string, body: unknown) {
    const before = await this.own(user, id);
    const { status } = parseBody(statusSchema, body);
    if (vendorStatus(before) === status) return presentVendor(before, user);
    const vendor = await this.prisma.vendor.update({ where: { id }, data: { status, statusChangedAt: new Date() } });
    await this.audit.record(user, 'vendor.status', 'vendor', id, { code: vendor.code, before: vendorStatus(before), after: status });
    return presentVendor(vendor, user);
  }

  /**
   * The vendor's offer on this survey (ADR 0086): contact person, per-country target group, LOI, IR, CPI and
   * completes, notes. Edited from the vendor's card; asked when the vendor is added.
   */
  async setOffer(user: AuthUser, id: string, body: unknown) {
    const before = await this.own(user, id);
    const input = parseBody(vendorOfferSchema, body);
    const vendor = await this.prisma.vendor.update({
      where: { id },
      data: { contactPerson: input.contactPerson, offerNotes: input.offerNotes, offers: input.offers as unknown as Prisma.InputJsonValue },
    });
    await this.audit.record(user, 'vendor.offer', 'vendor', id, {
      code: vendor.code,
      before: { contactPerson: before.contactPerson, offers: before.offers, offerNotes: before.offerNotes },
      after: { contactPerson: vendor.contactPerson, offers: vendor.offers, offerNotes: vendor.offerNotes },
    });
    return presentVendor(vendor, user);
  }

  /** Card order in the survey's Vendors list (move up/down): ids in the new order; vendors left out keep their place after them. */
  async reorder(user: AuthUser, projectId: string, body: unknown) {
    const { ids } = parseBody(orderSchema, body);
    const rows = sortVendors(await this.prisma.vendor.findMany({ where: { projectId, ...this.access.vendors(user) } }));
    if (!rows.length) throw new NotFoundException('Project not found');
    const known = new Set(rows.map((v) => v.id));
    const unknown = ids.find((i) => !known.has(i));
    if (unknown) throw new NotFoundException('Vendor not found');
    const order = [...new Set(ids), ...rows.map((v) => v.id).filter((i) => !ids.includes(i))];
    await Promise.all(order.map((vid, i) => this.prisma.vendor.update({ where: { id: vid }, data: { sortOrder: i } })));
    await this.audit.record(user, 'vendor.reorder', 'project', projectId, { ids: order });
    return this.list(user, projectId);
  }

  async rotate(user: AuthUser, id: string) {
    await this.own(user, id);
    const vendor = await this.prisma.vendor.update({ where: { id }, data: { secret: randomBytes(32).toString('hex') } });
    await this.audit.record(user, 'vendor.rotate_secret', 'vendor', id);
    return presentVendor(vendor, user);
  }

  /** Redirect QA: show exactly where a respondent would be sent for each status. */
  async preview(user: AuthUser, id: string, body: unknown) {
    const vendor = await this.own(user, id);
    const input = parseBody(previewSchema, body);
    const returnUrl = input.returnUrl ?? null;
    const resolved = await this.redirects.preview(
      vendor,
      { responseId: 'PREVIEW', uid: input.uid, country: input.country ?? null, returnUrl, entryParams: {} },
      input.status,
    );
    return { ...resolved, returnUrlAccepted: returnUrl ? isAllowedReturnUrl(returnUrl, vendor.dynamicAllowedHosts) : null };
  }
}

/** Express routes of VendorsController (mounted by src/http/app.ts). */
export function vendorsControllerRoutes(r: Router, c: VendorsController, kit: RouteKit) {
  r.get('/api/vendor-presets', ...kit.route({ controller: 'VendorsController', handler: 'presets', method: 'get' }, () => c.presets()));
  r.get(
    '/api/projects/:projectId/vendors',
    ...kit.route({ controller: 'VendorsController', handler: 'list', method: 'get' }, (req) =>
      c.list(req.user as AuthUser, req.params.projectId),
    ),
  );
  r.post(
    '/api/projects/:projectId/vendors',
    ...kit.route({ controller: 'VendorsController', handler: 'create', method: 'post', roles: [...CAN_EDIT] }, (req) =>
      c.create(req.user as AuthUser, req.params.projectId, req.body),
    ),
  );
  r.get(
    '/api/vendors/:id',
    ...kit.route({ controller: 'VendorsController', handler: 'get', method: 'get' }, (req) => c.get(req.user as AuthUser, req.params.id)),
  );
  r.put(
    '/api/vendors/:id',
    ...kit.route({ controller: 'VendorsController', handler: 'update', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.update(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.delete(
    '/api/vendors/:id',
    ...kit.route({ controller: 'VendorsController', handler: 'remove', method: 'delete', status: 204, roles: [...CAN_EDIT] }, (req) =>
      c.remove(req.user as AuthUser, req.params.id),
    ),
  );
  r.put(
    '/api/vendors/:id/status',
    ...kit.route({ controller: 'VendorsController', handler: 'setStatus', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.setStatus(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.put(
    '/api/vendors/:id/offer',
    ...kit.route({ controller: 'VendorsController', handler: 'setOffer', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.setOffer(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.put(
    '/api/projects/:projectId/vendors/order',
    ...kit.route({ controller: 'VendorsController', handler: 'reorder', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.reorder(req.user as AuthUser, req.params.projectId, req.body),
    ),
  );
  r.post(
    '/api/vendors/:id/rotate-secret',
    ...kit.route({ controller: 'VendorsController', handler: 'rotate', method: 'post', roles: [...CAN_EDIT] }, (req) =>
      c.rotate(req.user as AuthUser, req.params.id),
    ),
  );
  r.post(
    '/api/vendors/:id/redirect-preview',
    ...kit.route({ controller: 'VendorsController', handler: 'preview', method: 'post' }, (req) =>
      c.preview(req.user as AuthUser, req.params.id, req.body),
    ),
  );
}
