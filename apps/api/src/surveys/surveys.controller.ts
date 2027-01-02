import { ConflictException, NotFoundException, UnprocessableEntityException } from '../http/errors';
import type { Router } from 'express';
import { intParam, type RouteKit } from '../http/routes';
import type { Response as ExpressResponse } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config';
import type { Prisma } from '@zapx/db';
import { SURVEY_FOOTER_MAX, experienceSchema, fromJsonString, readOffers } from '@zapx/survey-schema';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { type AccessService, isScoped } from '../common/access.service';
import { parseBody } from '../common/validation';
import type { AuthUser } from '../auth/auth.types';
import { CAN_EDIT } from '../auth/decorators';
import { assertCurrentPassword, currentPasswordField } from '../auth/confirm-password';
import { type SurveysService } from './surveys.service';
import { ExportRunner } from '../exports/export-runner.service';
import { signParams } from '@zapx/redirect-core';
import { testSignature } from '../interview/interview.service';
import { countriesUpdateSchema, countryName, readCountries } from './survey-countries';
import { vendorStatus } from '../vendors/vendor-status';
import { accessUpdateSchema, applyAccessUpdate, publicAccess, readAccess, slugProblem, testLinkKey } from './survey-access';

/** A vendor's offer for one country (or its all-countries row), as the links answer shows it. */
function offerFor(raw: unknown, country: string) {
  const rows = readOffers(raw);
  const o = rows.find((r) => r.country === country) ?? rows.find((r) => r.country === '');
  return o ? { language: o.language, targetGroup: o.targetGroup, loi: o.loi, ir: o.ir, cpi: o.cpi, completes: o.completes } : null;
}

/** Runtime address of a survey: the permanent `/s/<id>` and, when set, the custom `/s/<slug>`. */
function runtimeBase() {
  return config().RUNTIME_BASE_URL.replace(/\/$/, '');
}
export function surveyUrls(survey: { id: string; slug: string | null; access?: unknown }) {
  const base = runtimeBase();
  const publicUrl = `${base}/s/${survey.id}`;
  const customUrl = survey.slug ? `${base}/s/${survey.slug}` : null;
  // Custom end variable (2026-12-16): the link ends with `?pid=` and the respondent id is appended.
  const endParam = readAccess(survey.access).endParam ?? null;
  return {
    publicUrl,
    customUrl,
    /**
     * The survey link ready for a respondent id: `…?uid=`, or the custom end variable (`…?pid=`).
     * The id typed after it is saved as the response's respondent id (2026-12-28).
     */
    idUrl: `${customUrl ?? publicUrl}?${endParam ?? 'uid'}=`,
    // Same address as the live links, plus the test key; the respondent id stays last (2026-12-11).
    testUrl: `${publicUrl}?test=${testLinkKey(survey.id)}&${endParam ?? 'uid'}=`,
  };
}

/** ADR 0078: restore and permanent delete carry the admin's own current password. Never stored or logged. */
const passwordConfirmSchema = z.object({ currentPassword: currentPasswordField }).passthrough();

const createSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  /** Start from a built-in template (its key) or a survey saved in the question bank (its id). */
  template: z.string().max(60).optional(),
  libraryItemId: z.string().max(60).optional(),
  /** Start from an imported survey file (a SampCode survey export: definition and optional design). */
  definition: z
    .unknown()
    .optional()
    .transform((v) => (v === undefined ? undefined : fromJsonString(v))),
  presentation: z
    .unknown()
    .optional()
    .transform((v) => (v === undefined ? undefined : fromJsonString(v))),
  /** Title shown to respondents (issue #135); the client's default or the survey name when left out. */
  title: z.string().trim().min(1, 'Enter the survey title').max(200).optional(),
  /** Footer under the survey; '' for none; the client's default when left out. */
  footer: z.string().max(SURVEY_FOOTER_MAX).optional(),
  /** Panel brand, audience and topic (ADR 0102): the design follows them from the start. */
  experience: experienceSchema.pick({ panel: true, audience: true, topic: true }).partial().optional(),
});
/**
 * Issue #141: a new survey is filed under its client, not under a project folder. The project still exists
 * behind it (one per survey, named after it) because vendors, redirects and member access hang off projects.
 */
const createForClientSchema = createSchema.extend({
  /** Client from the organization's company list (Companies page); left out = no client. */
  clientId: z.string().min(1).max(64).optional(),
  category: z.enum(['B2B', 'B2C', 'HEALTHCARE']).optional(),
});
const renameSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(1000).nullable().optional(),
});
const targetSchema = z.object({ targetCompletes: z.number().int().min(1).max(10_000_000).nullable() });
/** The survey definition without its launch settings: CAPI fieldwork (GPS, recording, geofences) goes back to the defaults. */
function designOnly(definition: unknown): unknown {
  if (!definition || typeof definition !== 'object' || Array.isArray(definition)) return definition;
  const def = definition as { settings?: Record<string, unknown> };
  if (!def.settings || typeof def.settings !== 'object') return definition;
  const { capi: _capi, ...settings } = def.settings;
  return { ...def, settings };
}

const duplicateSchema = z.object({ name: z.string().trim().min(1).max(200).optional(), projectId: z.string().max(60).optional() });
const SURVEY_SORTS = ['edited', 'created', 'name', 'responses'] as const;
// The definition and design may be sent as JSON objects or as JSON strings (Kunal 2026-12-31).
const draftSchema = z.object({
  definition: z.unknown().transform(fromJsonString),
  presentation: z
    .unknown()
    .optional()
    .transform((v) => (v === undefined ? undefined : fromJsonString(v))),
  expectedUpdatedAt: z.string().optional(),
});
const presentationBody = z.object({ presentation: z.unknown(), expectedUpdatedAt: z.string().optional() });
const quotaTargetSchema = z.object({ target: z.number().int().min(0).max(10_000_000).nullable() });
const statusSchema = z.object({ status: z.enum(['LIVE', 'PAUSED', 'CLOSED', 'INVOICING']) });
const linkSchema = z.object({
  vendorId: z.string().optional(),
  uid: z
    .string()
    .regex(/^[\x21-\x7e]{1,200}$/)
    .optional(),
  country: z.string().max(10).optional(),
  test: z.boolean().default(false),
  expiresInHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 365)
    .optional(),
});

export class SurveysController {
  constructor(
    private readonly surveys: SurveysService,
    private readonly prisma: PrismaService,
    private readonly exports: ExportRunner,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  list(user: AuthUser, projectId: string) {
    // Archived surveys are left out: they are listed under Settings > Archived surveys only, until restored.
    return this.prisma.survey.findMany({
      where: { projectId, ...this.access.surveys(user), archivedAt: null },
      orderBy: { createdAt: 'desc' },
    });
  }

  create(user: AuthUser, projectId: string, body: unknown) {
    const b = parseBody(createSchema, body);
    return this.surveys.create(user, projectId, b.name, {
      template: b.template,
      libraryItemId: b.libraryItemId,
      definition: b.definition,
      presentation: b.presentation,
      description: b.description,
      title: b.title,
      footer: b.footer,
      experience: b.experience,
    });
  }

  /** Issue #141: create a survey for a client (no project folder to pick). See createForClientSchema. */
  async createForClient(user: AuthUser, body: unknown) {
    const b = parseBody(createForClientSchema, body);
    const company = b.clientId
      ? await this.prisma.company.findFirst({
          where: { id: b.clientId, tenantId: user.tenantId, kind: { in: ['CLIENT', 'BOTH'] }, deletedAt: null },
        })
      : null;
    if (b.clientId && !company) throw new NotFoundException('That client is not in your company list');
    const projectData = {
      name: b.name,
      ...(company ? { client: company.name, clientId: company.id } : {}),
      ...(b.category ? { category: b.category } : {}),
    };
    return this.inOwnProject(user, projectData, (projectId) =>
      this.surveys.create(user, projectId, b.name, {
        template: b.template,
        libraryItemId: b.libraryItemId,
        definition: b.definition,
        presentation: b.presentation,
        description: b.description,
        title: b.title,
        footer: b.footer,
        experience: b.experience,
      }),
    );
  }

  /**
   * Issues #141 and #144: every survey has its own project record behind it (its vendors, end links, tracking
   * and member access), never a folder shared with other surveys. Makes that project, then the survey in it;
   * if the survey cannot be made the empty project is removed again.
   */
  private async inOwnProject<T>(
    user: AuthUser,
    projectData: { name: string; client?: string | null; clientId?: string | null; category?: string | null },
    make: (projectId: string) => Promise<T>,
  ): Promise<T> {
    const project = await this.prisma.project.create({
      data: {
        ...projectData,
        tenantId: user.tenantId,
        // A member who only sees assigned projects keeps seeing the survey they create.
        ...(isScoped(user) ? { members: { create: { userId: user.id, tenantId: user.tenantId } } } : {}),
      },
    });
    try {
      const made = await make(project.id);
      await this.audit.record(user, 'project.create', 'project', project.id, projectData);
      return made;
    } catch (e) {
      // Nothing was made: drop the empty project again so it does not linger.
      await this.prisma.projectMember.deleteMany({ where: { projectId: project.id } });
      await this.prisma.project.delete({ where: { id: project.id } });
      throw e;
    }
  }

  /** How many completes the survey needs (asked after publishing; Kunal, 2026-12-24). */
  async setTarget(user: AuthUser, id: string, body: unknown) {
    const { targetCompletes } = parseBody(targetSchema, body);
    const survey = await this.surveys.getSurvey(user, id);
    await this.prisma.survey.update({ where: { id }, data: { targetCompletes } });
    await this.audit.record(user, 'survey.target', 'survey', id, { before: survey.targetCompletes ?? null, after: targetCompletes });
    return { id, targetCompletes };
  }

  /**
   * Multi-country survey (ADR 0061): the survey's countries, the link mode, each country's vendors and
   * its completes so far. Vendors that were deleted drop out of the lists.
   */
  async countries(user: AuthUser, id: string) {
    const survey = await this.surveys.getSurvey(user, id);
    const cfg = readCountries(survey.countries);
    const live = new Set(
      (
        await this.prisma.vendor.findMany({
          where: { projectId: survey.projectId, tenantId: user.tenantId, deletedAt: null },
          select: { id: true },
        })
      ).map((v) => v.id),
    );
    const done = cfg.list.length
      ? await this.prisma.response.groupBy({
          by: ['country'],
          where: { surveyId: id, isTest: false, status: 'COMPLETE', country: { in: cfg.list.map((c) => c.code) } },
          _count: { _all: true },
        })
      : [];
    return {
      linkMode: cfg.linkMode,
      list: cfg.list.map((c) => ({
        ...c,
        name: countryName(c.code),
        vendorIds: c.vendorIds.filter((v) => live.has(v)),
        completes: done.find((d) => d.country === c.code)?._count._all ?? 0,
      })),
    };
  }

  async setCountries(user: AuthUser, id: string, body: unknown) {
    const input = parseBody(countriesUpdateSchema, body);
    const survey = await this.surveys.getSurvey(user, id);
    // A launched survey keeps at least one market (ADR 0064); surveys launched before that rule may have none.
    if (!input.list.length && readCountries(survey.countries).list.length && (survey.liveVersionId || survey.firstPublishedAt))
      throw new UnprocessableEntityException({
        message: 'A launched survey needs at least one country. Add another country before removing this one.',
      });
    const vendorIds = [...new Set(input.list.flatMap((c) => c.vendorIds))];
    if (vendorIds.length) {
      const found = await this.prisma.vendor.count({
        where: { id: { in: vendorIds }, projectId: survey.projectId, tenantId: user.tenantId, deletedAt: null },
      });
      if (found !== vendorIds.length) throw new NotFoundException('A chosen vendor is not a vendor of this survey');
    }
    const value = { linkMode: input.linkMode, list: input.list.map((c) => ({ ...c, vendorIds: [...new Set(c.vendorIds)] })) };
    await this.prisma.survey.update({ where: { id }, data: { countries: value as Prisma.InputJsonValue } });
    await this.audit.record(user, 'survey.countries', 'survey', id, { before: readCountries(survey.countries), after: value });
    return this.countries(user, id);
  }

  /**
   * Every survey the member can see, across projects: search, status filter, sort and pages. Each row
   * carries its permanent link and real response counts.
   */
  async all(user: AuthUser, q: Record<string, unknown>) {
    const search = typeof q.q === 'string' ? q.q.trim().slice(0, 100) : '';
    const statusRaw = typeof q.status === 'string' ? q.status.toUpperCase() : '';
    const archived = q.archived === 'true';
    const sort = (SURVEY_SORTS as readonly string[]).includes(String(q.sort))
      ? (String(q.sort) as (typeof SURVEY_SORTS)[number])
      : 'edited';
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 20));
    const page = Math.max(1, Number(q.page) || 1);
    // Issue #141: filter by client (a company id from the Companies page, or "none" for surveys without one).
    const clientId = typeof q.clientId === 'string' ? q.clientId.trim().slice(0, 64) : '';
    const where = {
      ...this.access.surveys(user),
      ...(clientId
        ? {
            AND: [
              clientId === 'none' ? { project: { OR: [{ clientId: null }, { clientId: { isSet: false } }] } } : { project: { clientId } },
            ],
          }
        : {}),
      archivedAt: archived ? { not: null } : null,
      ...(['DRAFT', 'LIVE', 'PAUSED', 'CLOSED', 'INVOICING'].includes(statusRaw)
        ? { status: statusRaw as 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING' }
        : {}),
      ...(search
        ? { OR: [{ name: { contains: search, mode: 'insensitive' as const } }, { id: search }, { slug: search.toLowerCase() }] }
        : {}),
    };
    const total = await this.prisma.survey.count({ where });
    // "Last modified" mixes two dates and "responses" needs the counts, so those sorts are done here: on a light
    // list of every match (capped), and only the page shown is then read in full (2026-12-31 performance work).
    const byResponses = sort === 'responses';
    const inMemory = byResponses || sort === 'edited';
    let pageIds: string[] | null = null;
    let tallyAll: Map<string, Tally> | null = null;
    if (inMemory) {
      const light = await this.prisma.survey.findMany({
        where,
        orderBy: byResponses ? { createdAt: 'desc' } : { updatedAt: 'desc' },
        take: 2000,
        select: { id: true, updatedAt: true, editedAt: true },
      });
      if (byResponses) {
        tallyAll = await responseTally(
          this.prisma,
          user.tenantId,
          light.map((r) => r.id),
        );
        const n = (id: string) => tallyAll!.get(id)?.total ?? 0;
        light.sort((a, b) => n(b.id) - n(a.id));
      } else {
        const edited = (r: (typeof light)[number]) => (r.editedAt && r.editedAt > r.updatedAt ? r.editedAt : r.updatedAt).getTime();
        light.sort((a, b) => edited(b) - edited(a));
      }
      pageIds = light.slice((page - 1) * pageSize, page * pageSize).map((r) => r.id);
    }
    const fetched = await this.prisma.survey.findMany({
      where: pageIds ? { id: { in: pageIds } } : where,
      orderBy: sort === 'name' ? { name: 'asc' } : { createdAt: 'desc' },
      skip: pageIds ? 0 : (page - 1) * pageSize,
      take: pageIds ? pageIds.length : pageSize,
      include: { project: { select: { id: true, name: true, client: true, clientId: true, category: true } } },
    });
    const rows = pageIds
      ? pageIds.map((id) => fetched.find((r) => r.id === id)).filter((r): r is (typeof fetched)[number] => !!r)
      : fetched;
    const ids = rows.map((r) => r.id);
    const tally = tallyAll ?? (await responseTally(this.prisma, user.tenantId, ids));
    const zero = (): Tally => ({ total: 0, complete: 0, terminate: 0, quotaFull: 0 });
    // Publish information per survey (issue #144): the live version and when it was published.
    const liveIds = rows.map((r) => r.liveVersionId).filter((v): v is string => !!v);
    const liveVersions = new Map(
      (liveIds.length
        ? await this.prisma.surveyVersion.findMany({
            where: { id: { in: liveIds } },
            select: { id: true, version: true, publishedAt: true },
          })
        : []
      ).map((v) => [v.id, v]),
    );
    const items = rows.map((r) => {
      const t = tally.get(r.id) ?? zero();
      const live = r.liveVersionId ? liveVersions.get(r.liveVersionId) : undefined;
      const access = readAccess(r.access);
      const edited = r.editedAt && r.editedAt > r.updatedAt ? r.editedAt : r.updatedAt;
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        status: r.status,
        projectId: r.projectId,
        projectName: r.project.name,
        // Optional columns of the list (issue #133).
        client: r.project.client ?? null,
        clientId: r.project.clientId ?? null,
        category: r.project.category ?? null,
        createdAt: r.createdAt,
        lastModified: edited,
        publishedAt: r.firstPublishedAt,
        archivedAt: r.archivedAt,
        published: !!r.liveVersionId,
        /** Version respondents get now, and when it was published (issue #144). */
        liveVersion: live?.version ?? null,
        lastPublishedAt: live?.publishedAt ?? null,
        openLink: access.open,
        responses: t.total,
        completes: t.complete,
        terminates: t.terminate,
        quotaFull: t.quotaFull,
        /** Incidence rate: completes among the respondents who qualified or were screened out. */
        incidenceRate: t.complete + t.terminate ? Math.round((t.complete / (t.complete + t.terminate)) * 1000) / 10 : null,
        /** Completes wanted: asked after publishing (Kunal, 2026-12-24). */
        target: r.targetCompletes ?? null,
        completionRate: t.total ? Math.round((t.complete / t.total) * 1000) / 10 : null,
        ...surveyUrls(r),
      };
    });
    return { total, page, pageSize, items };
  }

  /** Rename or describe the survey. The survey's links do not change. */
  async rename(user: AuthUser, id: string, body: unknown) {
    const b = parseBody(renameSchema, body);
    await this.surveys.getSurvey(user, id);
    const updated = await this.prisma.survey.update({
      where: { id },
      data: { ...(b.name ? { name: b.name } : {}), ...(b.description !== undefined ? { description: b.description || null } : {}) },
    });
    await this.audit.record(user, 'survey.rename', 'survey', id, { name: b.name ?? null });
    return updated;
  }

  /** Public link settings and custom URL ending. The permanent `/s/<id>` link never changes. */
  async setAccess(user: AuthUser, id: string, body: unknown) {
    const b = parseBody(accessUpdateSchema, body);
    const survey = await this.surveys.getSurvey(user, id);
    let slug: string | null | undefined;
    if (b.slug !== undefined) {
      slug = b.slug ? b.slug.trim().toLowerCase() : null;
      if (slug) {
        const problem = slugProblem(slug);
        if (problem) throw new ConflictException(problem);
        const taken = await this.prisma.survey.findFirst({ where: { slug, id: { not: id } }, select: { id: true } });
        if (taken) throw new ConflictException('This URL ending is already used by another survey');
      }
    }
    const next = applyAccessUpdate(readAccess(survey.access), b);
    if (next.startsAt && next.endsAt && new Date(next.endsAt) <= new Date(next.startsAt))
      throw new ConflictException('The end date must be after the start date');
    const updated = await this.prisma.survey.update({
      where: { id },
      data: { access: next as unknown as Prisma.InputJsonValue, ...(slug !== undefined ? { slug } : {}) },
    });
    await this.audit.record(user, 'survey.access', 'survey', id, {
      open: next.open,
      password: !!next.passwordHash,
      slug: updated.slug,
      responseLimit: next.responseLimit ?? null,
      endParam: next.endParam ?? null,
    });
    return this.linkTemplates(user, id);
  }

  /**
   * Copy survey (Kunal, 2026-12-26): a new draft survey with the design only: every page (section), question,
   * logic, quota, variable, welcome page, thank-you text, languages and theme of the latest version. Nothing about
   * sample or launch comes along: no respondents or data, no vendors or end links, no completes target, no
   * phone-app or face-to-face (CAPI) fieldwork settings, no password/schedule/custom link, and it is not published.
   */
  async duplicate(user: AuthUser, id: string, body: unknown) {
    const b = parseBody(duplicateSchema, body);
    const survey = await this.surveys.getSurvey(user, id);
    const latest = await this.prisma.surveyVersion.findFirst({ where: { surveyId: id }, orderBy: { version: 'desc' } });
    if (!latest) throw new NotFoundException('Survey has no versions');
    const name = b.name ?? `${survey.name} (copy)`;
    const from = {
      definition: designOnly(latest.definition),
      presentation: latest.presentation,
      description: survey.description ?? undefined,
    };
    // Issue #144: a copy is a survey of its own (own link, vendors, end links and tracking), for the same client
    // and category; it joins another project only when an API caller names one.
    const source = await this.prisma.project.findUniqueOrThrow({ where: { id: survey.projectId } });
    const copy = b.projectId
      ? await this.surveys.create(user, b.projectId, name, from)
      : await this.inOwnProject(
          user,
          { name, client: source.client ?? null, clientId: source.clientId ?? null, category: source.category ?? null },
          (projectId) => this.surveys.create(user, projectId, name, from),
        );
    await this.audit.record(user, 'survey.duplicate', 'survey', copy.id, { from: id });
    return copy;
  }

  /**
   * Archive: hide from the lists and turn new respondents away. Kunal 2026-12-30: only a Draft or a Closed
   * survey can be archived (a Live or Hold survey must be closed first). Archived surveys are listed under
   * Settings > Archived surveys, where they can be restored.
   * Kunal 2026-12-30: restoring is for admins only, confirmed with the admin's own current password (ADR 0078).
   */
  async archive(user: AuthUser, id: string, archived: boolean, body?: unknown) {
    const survey = await this.surveys.getSurvey(user, id, { archived: true });
    if (!archived)
      await assertCurrentPassword(this.prisma, user, parseBody(passwordConfirmSchema, body ?? {}).currentPassword, 'Restoring a survey');
    if (archived && survey.status !== 'DRAFT' && survey.status !== 'CLOSED')
      throw new ConflictException('Only a Draft or Closed survey can be archived; close the survey first');
    const updated = await this.prisma.survey.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
    await this.audit.record(user, archived ? 'survey.archive' : 'survey.restore', 'survey', id);
    return updated;
  }

  detail(user: AuthUser, id: string) {
    return this.surveys.detail(user, id);
  }

  async draft(user: AuthUser, id: string) {
    const draft = user.role === 'VIEWER' ? await this.latest(user, id) : await this.surveys.draft(user, id);
    return { version: draft, check: this.surveys.check(draft.definition, draft.presentation) };
  }

  private async latest(user: AuthUser, id: string) {
    await this.surveys.getSurvey(user, id);
    return this.prisma.surveyVersion.findFirstOrThrow({ where: { surveyId: id }, orderBy: { version: 'desc' } });
  }

  saveDraft(user: AuthUser, id: string, body: unknown) {
    const input = parseBody(draftSchema, body);
    return this.surveys.saveDraft(user, id, input.definition, input.expectedUpdatedAt);
  }

  savePresentation(user: AuthUser, id: string, body: unknown) {
    const input = parseBody(presentationBody, body);
    return this.surveys.savePresentation(user, id, input.presentation, input.expectedUpdatedAt);
  }

  /** Check any definition (e.g. unsaved edits) without saving it. */
  async check(user: AuthUser, id: string, body: unknown) {
    await this.surveys.getSurvey(user, id);
    const input = parseBody(draftSchema, body);
    return this.surveys.check(input.definition, input.presentation);
  }

  publish(user: AuthUser, id: string) {
    return this.surveys.publish(user, id);
  }

  status(user: AuthUser, id: string, body: unknown) {
    return this.surveys.setStatus(user, id, parseBody(statusSchema, body).status);
  }

  /** Soft delete. A live survey must be paused or closed first. Responses are kept. */
  async remove(user: AuthUser, id: string) {
    const survey = await this.surveys.getSurvey(user, id);
    if (survey.status === 'LIVE') throw new ConflictException('Pause or close the survey before deleting it');
    await this.prisma.survey.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.record(user, 'survey.delete', 'survey', id);
  }

  /**
   * Kunal 2026-12-30: an archived survey that was only ever a draft (never published, so never launched in any
   * market, and no real responses) can be removed permanently from Settings > Archived surveys. The survey and
   * everything stored for it (draft versions, QA runs, change sets, media, test responses...) are deleted; the
   * operation log keeps a `survey.delete_permanent` entry with its name. Anything ever published can only be restored.
   */
  async removePermanently(user: AuthUser, id: string, body?: unknown) {
    const survey = await this.surveys.getSurvey(user, id, { archived: true });
    if (!survey.archivedAt) throw new ConflictException('Archive the survey before removing it permanently');
    // ADR 0078: admins only, confirmed with the admin's own current password.
    await assertCurrentPassword(
      this.prisma,
      user,
      parseBody(passwordConfirmSchema, body ?? {}).currentPassword,
      'Deleting a survey permanently',
    );
    const published = await this.prisma.surveyVersion.count({ where: { surveyId: id, status: { not: 'DRAFT' } } });
    if (survey.status !== 'DRAFT' || survey.firstPublishedAt || survey.liveVersionId || published)
      throw new ConflictException('Only a survey that was never published or launched can be removed permanently; restore it instead');
    if (await this.prisma.response.count({ where: { surveyId: id, isTest: false } }))
      throw new ConflictException('This survey has real responses, so it cannot be removed permanently');
    const testIds = (await this.prisma.response.findMany({ where: { surveyId: id }, select: { id: true } })).map((r) => r.id);
    const where = { surveyId: id };
    const p = this.prisma;
    const caseIds = (await p.catiCase.findMany({ where, select: { id: true } })).map((c) => c.id);
    const distributionIds = (await p.distribution.findMany({ where, select: { id: true } })).map((d) => d.id);
    // Rows that point at a test response or at the survey go first: relations are checked by Prisma on MongoDB.
    await p.$transaction([
      p.outboundCallback.deleteMany({ where: { responseId: { in: testIds } } }),
      p.capture.deleteMany({ where }),
      p.openEndFingerprint.deleteMany({ where }),
      p.redirectEvent.deleteMany({ where }),
      p.backCheck.deleteMany({ where }),
      p.qualityAppeal.deleteMany({ where }),
      p.catiCall.deleteMany({ where: { caseId: { in: caseIds } } }),
      p.catiDial.deleteMany({ where }),
      p.catiCase.deleteMany({ where }),
      p.catiSettings.deleteMany({ where }),
      p.catiDialer.deleteMany({ where }),
      p.capiAssignment.deleteMany({ where }),
      p.response.deleteMany({ where }),
      p.surveyVersion.deleteMany({ where }),
      p.quotaCount.deleteMany({ where }),
      p.qaTestCase.deleteMany({ where }),
      p.qaRun.deleteMany({ where }),
      p.changeSet.deleteMany({ where }),
      p.report.deleteMany({ where }),
      p.mediaAsset.deleteMany({ where }),
      p.blockExposure.deleteMany({ where }),
      p.invitation.deleteMany({ where: { distributionId: { in: distributionIds } } }),
      p.contact.deleteMany({ where }),
      p.distribution.deleteMany({ where }),
      p.sampleonAudienceRequest.deleteMany({ where }),
      p.survey.delete({ where: { id } }),
    ]);
    await this.audit.record(user, 'survey.delete_permanent', 'survey', id, { name: survey.name, projectId: survey.projectId });
  }

  versions(user: AuthUser, id: string) {
    return this.surveys.versions(user, id);
  }

  version(user: AuthUser, id: string, version: number) {
    return this.surveys.version(user, id, version);
  }

  quotas(user: AuthUser, id: string) {
    return this.surveys.quotas(user, id);
  }

  /** Live quota adjustment: change a target without republishing (null restores the published one). */
  setQuotaTarget(user: AuthUser, id: string, quotaId: string, body: unknown) {
    const { target } = parseBody(quotaTargetSchema, body);
    return this.surveys.setQuotaTarget(user, id, quotaId, target);
  }

  responses(user: AuthUser, id: string, includeTest?: string, take?: string) {
    return this.surveys.responses(user, id, { includeTest: includeTest === 'true', take: Math.min(500, Math.max(1, Number(take) || 100)) });
  }

  /**
   * Build a survey link. Vendor links carry vid/uid/cc and, if the vendor requires it, an HMAC
   * signature. Test links are signed by SampCode, are flagged in the data and never count toward quotas.
   */
  async link(user: AuthUser, id: string, body: unknown) {
    const survey = await this.surveys.getSurvey(user, id);
    const input = parseBody(linkSchema, body);
    const params: Record<string, string> = {};
    let template: string | null = null;
    let issuedUid: string;
    const base = `${config().RUNTIME_BASE_URL.replace(/\/$/, '')}/s/${id}`;
    if (input.vendorId) {
      const vendor = await this.prisma.vendor.findFirst({
        where: { id: input.vendorId, projectId: survey.projectId, tenantId: user.tenantId },
      });
      if (!vendor) throw new NotFoundException('Vendor not found');
      params.vid = vendor.code;
      template = liveLinkTemplate(base, vendor);
      const idParam = respondentIdParam(vendor);
      if (input.country) params.cc = input.country;
      // Market research convention (Studio feedback V2): the respondent id is the link's last value.
      const uid = input.uid ?? (input.test ? `TEST-${randomBytes(4).toString('hex')}` : '');
      if (!uid) throw new NotFoundException('Provide a uid for a live vendor link');
      // The vendor may name the respondent id differently (pid=, rid=…); it is signed under that name.
      params[idParam] = issuedUid = uid;
      if (input.test) {
        params.tsig = testSignature(id, uid);
        params.test = '1';
      }
      if (vendor.requireSignedEntry) {
        if (input.expiresInHours) params.exp = String(Math.floor(Date.now() / 1000) + input.expiresInHours * 3600);
        params.sig = signParams(params, vendor.secret);
      }
      moveUidLast(params, idParam);
    } else {
      if (!input.test) throw new NotFoundException('Choose a vendor, or create a test link');
      if (input.country) params.cc = input.country;
      params.test = '1';
      params.uid = input.uid ?? `TEST-${randomBytes(4).toString('hex')}`;
      params.tsig = testSignature(id, params.uid);
      issuedUid = params.uid;
      moveUidLast(params);
    }
    const url = `${base}?${new URLSearchParams(params).toString()}`;
    await this.audit.record(user, input.test ? 'survey.link.test' : 'survey.link.vendor', 'survey', id, {
      vid: params.vid ?? null,
      uid: issuedUid,
    });
    return { url, template };
  }

  /**
   * Studio feedback V2: the live link of every vendor of the survey's project, to show under the
   * project and after publishing. Each ends with `uid=`, where the vendor appends the respondent id.
   * Nothing is issued, so nothing is audited.
   */
  async linkTemplates(user: AuthUser, id: string) {
    const survey = await this.surveys.getSurvey(user, id);
    const base = `${runtimeBase()}/s/${id}`;
    const vendors = await this.prisma.vendor.findMany({
      where: { projectId: survey.projectId, tenantId: user.tenantId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    const urls = surveyUrls(survey);
    const testKey = testLinkKey(survey.id);
    const countries = readCountries(survey.countries);
    return {
      surveyId: survey.id,
      published: !!survey.liveVersionId,
      status: survey.status,
      archived: !!survey.archivedAt,
      ...urls,
      slug: survey.slug,
      embedHtml: `<iframe src="${urls.customUrl ?? urls.publicUrl}" title="${survey.name.replace(/[<>&"]/g, '')}" width="100%" height="720" style="border:0;max-width:100%" loading="lazy" allow="camera; microphone"></iframe>`,
      access: publicAccess(readAccess(survey.access)),
      live: vendors.map((v) => ({
        vendorId: v.id,
        vendor: v.name,
        code: v.code,
        integration: v.integration,
        /** Name of the respondent id parameter the link ends with (uid, pid, rid…). */
        idParam: respondentIdParam(v),
        /** The panel's placeholder after `uid=`, or null (ADR 0067). */
        idMacro: v.uidMacro ?? null,
        /** Active / Hold / Closed: Hold and Closed turn new respondents away (ADR 0067). */
        status: vendorStatus(v),
        template: liveLinkTemplate(base, v),
        /** The same link with the survey's test key added before the respondent id. */
        testTemplate: testLinkTemplate(base, v, testKey),
      })),
      countries: {
        linkMode: countries.linkMode,
        list: countries.list.map((c) => ({
          code: c.code,
          name: countryName(c.code),
          /** The survey link for this country (it carries cc=<country>). */
          publicUrl: withCountry(urls.idUrl, c.code),
          testUrl: withCountry(urls.testUrl, c.code),
          live: vendors
            .filter((v) => c.vendorIds.includes(v.id))
            .map((v) => ({
              vendorId: v.id,
              vendor: v.name,
              code: v.code,
              integration: v.integration,
              idParam: respondentIdParam(v),
              idMacro: v.uidMacro ?? null,
              status: vendorStatus(v),
              template: liveLinkTemplate(base, v, c.code),
              testTemplate: testLinkTemplate(base, v, testKey, c.code),
              /**
               * What the vendor was offered in this country (ADR 0086), or null: Supply360 reads LOI, IR and CPI
               * from here (ADR 0096).
               */
              offer: offerFor(v.offers, c.code),
            })),
        })),
      },
    };
  }

  /** Direct download for small exports (up to EXPORT_SYNC_MAX_ROWS rows); larger ones run as jobs. */
  async export(user: AuthUser, id: string, res: ExpressResponse, format = 'csv', includeTest?: string, status?: string) {
    const out = await this.exports.build(
      user,
      id,
      {
        format: format === 'xlsx' || format === 'sav' ? format : 'csv',
        includeTest: includeTest === 'true',
        statuses: status ? status.toUpperCase().split(',') : undefined,
      },
      { maxRows: ExportRunner.syncLimit() },
    );
    res.setHeader('Content-Type', out.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${out.name}"`);
    res.send(out.data);
  }
}

type LinkVendor = {
  code: string;
  redirectMode: string;
  dynamicParam: string;
  requireSignedEntry: boolean;
  uidParam?: string | null;
  uidMacro?: string | null;
};

/** The vendor's respondent id parameter: `uid` unless the vendor uses another name (pid, rid…). */
export function respondentIdParam(vendor: { uidParam?: string | null }): string {
  return vendor.uidParam || 'uid';
}

/** A link with `cc=<country>` added before its last parameter (the respondent id stays last). */
function withCountry(url: string, country: string): string {
  const q = url.indexOf('?');
  if (q < 0) return `${url}?cc=${country}`;
  const last = url.lastIndexOf('&');
  return last > q ? `${url.slice(0, last)}&cc=${country}${url.slice(last)}` : `${url.slice(0, q + 1)}cc=${country}&${url.slice(q + 1)}`;
}

/** Starts a vendor link; a per-country link (ADR 0061) carries `cc=<country>` right after the vendor ID. */
function linkStart(base: string, vendor: LinkVendor, country?: string): string {
  let t = `${base}?vid=${encodeURIComponent(vendor.code)}`;
  if (country) t += `&cc=${country}`;
  if (vendor.redirectMode !== 'STATIC') t += `&${vendor.dynamicParam}=[RETURN_URL]`;
  if (vendor.requireSignedEntry) t += '&exp=[UNIX_SECONDS]&sig=[HMAC_SHA256]';
  return t;
}

/**
 * A vendor's live link: `…/s/<survey>?vid=<code>[&<return param>=[RETURN_URL]][&exp=…&sig=…]&uid=`.
 * The respondent id goes last, empty, so the vendor's system can simply append it (the usual market
 * research link format). Its name is the vendor's choice (uid=, pid=, rid=…). When the vendor gave its
 * panel's placeholder for the id (e.g. `[%RID%]`), the link ends with it: `&uid=[%RID%]` (ADR 0067).
 */
export function liveLinkTemplate(base: string, vendor: LinkVendor, country?: string): string {
  return `${linkStart(base, vendor, country)}&${respondentIdParam(vendor)}=${vendor.uidMacro ?? ''}`;
}

/**
 * The vendor's test link: exactly its live link with `&test=<key>` added before the respondent id
 * (Kunal, 2026-12-11), so the two are easy to compare. The key is the survey's permanent test key:
 * a plain `&test` would let anyone holding a live link enter as a tester, past quotas and closed status.
 * It ends with an empty respondent id even when the vendor has a placeholder, so each test visit is a new tester.
 */
export function testLinkTemplate(base: string, vendor: LinkVendor, testKey: string, country?: string): string {
  return `${linkStart(base, vendor, country)}&test=${testKey}&${respondentIdParam(vendor)}=`;
}

/** Puts the respondent id (`uid`, or the vendor's name for it) at the end of the link's parameters (keys keep insertion order). */
function moveUidLast(params: Record<string, string>, name = 'uid') {
  const uid = params[name];
  if (uid === undefined) return;
  delete params[name];
  params[name] = uid;
}

/** Express routes of SurveysController (mounted by src/http/app.ts). */
export function surveysControllerRoutes(r: Router, c: SurveysController, kit: RouteKit) {
  r.get(
    '/api/projects/:projectId/surveys',
    ...kit.route({ controller: 'SurveysController', handler: 'list', method: 'get' }, (req) =>
      c.list(req.user as AuthUser, req.params.projectId),
    ),
  );
  r.post(
    '/api/projects/:projectId/surveys',
    ...kit.route({ controller: 'SurveysController', handler: 'create', method: 'post', roles: [...CAN_EDIT] }, (req) =>
      c.create(req.user as AuthUser, req.params.projectId, req.body),
    ),
  );
  r.post(
    '/api/surveys',
    ...kit.route({ controller: 'SurveysController', handler: 'createForClient', method: 'post', roles: [...CAN_EDIT] }, (req) =>
      c.createForClient(req.user as AuthUser, req.body),
    ),
  );
  r.get(
    '/api/surveys',
    ...kit.route({ controller: 'SurveysController', handler: 'all', method: 'get' }, (req) =>
      c.all(req.user as AuthUser, req.query as Record<string, unknown>),
    ),
  );
  r.get(
    '/api/surveys/:id',
    ...kit.route({ controller: 'SurveysController', handler: 'detail', method: 'get' }, (req) =>
      c.detail(req.user as AuthUser, req.params.id),
    ),
  );
  r.patch(
    '/api/surveys/:id',
    ...kit.route({ controller: 'SurveysController', handler: 'rename', method: 'patch', roles: [...CAN_EDIT] }, (req) =>
      c.rename(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.get(
    '/api/surveys/:id/countries',
    ...kit.route({ controller: 'SurveysController', handler: 'countries', method: 'get' }, (req) =>
      c.countries(req.user as AuthUser, req.params.id),
    ),
  );
  r.put(
    '/api/surveys/:id/countries',
    ...kit.route({ controller: 'SurveysController', handler: 'setCountries', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.setCountries(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.put(
    '/api/surveys/:id/target',
    ...kit.route({ controller: 'SurveysController', handler: 'setTarget', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.setTarget(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.put(
    '/api/surveys/:id/access',
    ...kit.route({ controller: 'SurveysController', handler: 'setAccess', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.setAccess(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.post(
    '/api/surveys/:id/duplicate',
    ...kit.route({ controller: 'SurveysController', handler: 'duplicate', method: 'post', roles: [...CAN_EDIT] }, (req) =>
      c.duplicate(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.post(
    '/api/surveys/:id/archive',
    ...kit.route({ controller: 'SurveysController', handler: 'archive', method: 'post', status: 200, roles: [...CAN_EDIT] }, (req) =>
      c.archive(req.user as AuthUser, req.params.id, true),
    ),
  );
  r.post(
    '/api/surveys/:id/restore',
    // ADR 0078: admins only, with their own current password in the body.
    ...kit.route({ controller: 'SurveysController', handler: 'restore', method: 'post', status: 200, roles: ['ADMIN'] }, (req) =>
      c.archive(req.user as AuthUser, req.params.id, false, req.body),
    ),
  );
  r.get(
    '/api/surveys/:id/draft',
    ...kit.route({ controller: 'SurveysController', handler: 'draft', method: 'get' }, (req) =>
      c.draft(req.user as AuthUser, req.params.id),
    ),
  );
  r.put(
    '/api/surveys/:id/draft',
    ...kit.route({ controller: 'SurveysController', handler: 'saveDraft', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.saveDraft(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.put(
    '/api/surveys/:id/draft/presentation',
    ...kit.route({ controller: 'SurveysController', handler: 'savePresentation', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.savePresentation(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.post(
    '/api/surveys/:id/check',
    ...kit.route({ controller: 'SurveysController', handler: 'check', method: 'post' }, (req) =>
      c.check(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.post(
    '/api/surveys/:id/publish',
    ...kit.route({ controller: 'SurveysController', handler: 'publish', method: 'post', roles: [...CAN_EDIT] }, (req) =>
      c.publish(req.user as AuthUser, req.params.id),
    ),
  );
  r.post(
    '/api/surveys/:id/status',
    ...kit.route({ controller: 'SurveysController', handler: 'status', method: 'post', roles: [...CAN_EDIT] }, (req) =>
      c.status(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.delete(
    '/api/surveys/:id',
    ...kit.route({ controller: 'SurveysController', handler: 'remove', method: 'delete', status: 204, roles: [...CAN_EDIT] }, (req) =>
      c.remove(req.user as AuthUser, req.params.id),
    ),
  );
  r.delete(
    '/api/surveys/:id/permanent',
    ...kit.route(
      { controller: 'SurveysController', handler: 'removePermanently', method: 'delete', status: 204, roles: ['ADMIN'] },
      (req) => c.removePermanently(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.get(
    '/api/surveys/:id/versions',
    ...kit.route({ controller: 'SurveysController', handler: 'versions', method: 'get' }, (req) =>
      c.versions(req.user as AuthUser, req.params.id),
    ),
  );
  r.get(
    '/api/surveys/:id/versions/:version',
    ...kit.route({ controller: 'SurveysController', handler: 'version', method: 'get' }, (req) =>
      c.version(req.user as AuthUser, req.params.id, intParam(req.params.version)),
    ),
  );
  r.get(
    '/api/surveys/:id/quotas',
    ...kit.route({ controller: 'SurveysController', handler: 'quotas', method: 'get' }, (req) =>
      c.quotas(req.user as AuthUser, req.params.id),
    ),
  );
  r.put(
    '/api/surveys/:id/quotas/:quotaId',
    ...kit.route({ controller: 'SurveysController', handler: 'setQuotaTarget', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.setQuotaTarget(req.user as AuthUser, req.params.id, req.params.quotaId, req.body),
    ),
  );
  r.get(
    '/api/surveys/:id/responses',
    ...kit.route({ controller: 'SurveysController', handler: 'responses', method: 'get' }, (req) =>
      c.responses(req.user as AuthUser, req.params.id, req.query.includeTest as string, req.query.take as string),
    ),
  );
  r.get(
    '/api/surveys/:id/links',
    ...kit.route({ controller: 'SurveysController', handler: 'linkTemplates', method: 'get' }, (req) =>
      c.linkTemplates(req.user as AuthUser, req.params.id),
    ),
  );
  r.post(
    '/api/surveys/:id/links',
    ...kit.route({ controller: 'SurveysController', handler: 'link', method: 'post', roles: [...CAN_EDIT] }, (req) =>
      c.link(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.get(
    '/api/surveys/:id/export',
    ...kit.route({ controller: 'SurveysController', handler: 'export', method: 'get', raw: true }, (req, res) =>
      c.export(
        req.user as AuthUser,
        req.params.id,
        res,
        req.query.format as string | undefined,
        req.query.includeTest as string,
        req.query.status as string,
      ),
    ),
  );
}

interface Tally {
  total: number;
  complete: number;
  terminate: number;
  quotaFull: number;
}

/**
 * Real (not test) responses per survey, by outcome. A plain grouped query that the
 * Response(surveyId, isTest, status, startedAt, tenantId) index answers on its own, without reading the responses
 * (2026-12-31 performance work).
 */
async function responseTally(prisma: PrismaService, tenantId: string, ids: string[]): Promise<Map<string, Tally>> {
  const tally = new Map<string, Tally>();
  if (!ids.length) return tally;
  const counts = (await prisma.response.aggregateRaw({
    pipeline: [
      { $match: { surveyId: { $in: ids }, isTest: false, tenantId } },
      { $group: { _id: { s: '$surveyId', st: '$status' }, n: { $sum: 1 } } },
    ],
  })) as unknown as Array<{ _id: { s: string; st: string }; n: number }>;
  for (const c of counts) {
    const t = tally.get(c._id.s) ?? { total: 0, complete: 0, terminate: 0, quotaFull: 0 };
    const n = Number(c.n);
    t.total += n;
    if (c._id.st === 'COMPLETE') t.complete += n;
    if (c._id.st === 'TERMINATE') t.terminate += n;
    if (c._id.st === 'QUOTA_FULL') t.quotaFull += n;
    tally.set(c._id.s, t);
  }
  return tally;
}
