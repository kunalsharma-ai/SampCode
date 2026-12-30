import { ConflictException, NotFoundException } from '../http/errors';
import type { Router } from 'express';
import type { RouteKit } from '../http/routes';
import { z } from 'zod';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { type AccessService, isScoped } from '../common/access.service';
import { parseBody } from '../common/validation';
import type { AuthUser } from '../auth/auth.types';
import { CAN_EDIT } from '../auth/decorators';

const createSchema = z.object({
  name: z.string().min(1).max(200),
  /** Client from the organization's company list (Companies page). Wins over `client`. */
  clientId: z.string().min(1).max(64).optional(),
  /** Free-text client name (API callers and older studios). */
  client: z.string().max(200).optional(),
  /** Project category (issue #133). */
  category: z.enum(['B2B', 'B2C', 'HEALTHCARE']).optional(),
});
const clientSchema = z.object({ clientId: z.string().min(1).max(64).nullable() });
export const PROJECT_CATEGORIES = ['B2B', 'B2C', 'HEALTHCARE'] as const;
const categorySchema = z.object({ category: z.enum(PROJECT_CATEGORIES).nullable() });

export const PROJECT_STATUSES = ['DRAFT', 'UNDER_APPROVAL', 'APPROVED', 'RUNNING', 'PAUSED', 'COMPLETED', 'INVOICING'] as const;
export type ProjectStatusName = (typeof PROJECT_STATUSES)[number];
const statusSchema = z.object({ status: z.enum(PROJECT_STATUSES).nullable() });

/**
 * The status shown for a project (client feedback 2026-11). Field work is a fact, so a live survey
 * makes the project running, then paused or completed, unless the team set one of those itself;
 * before field work the team's draft / under approval / approved applies (draft when unset).
 */
/** A survey that left DRAFT has been published at least once. */
export const hasPublishedSurvey = (surveys: Array<{ status: string }>) => surveys.some((s) => s.status !== 'DRAFT');

export function projectStatus(set: ProjectStatusName | null | undefined, surveys: Array<{ status: string }>): ProjectStatusName {
  // Kunal (2026-12-16): a project is Live (or on Hold) only once a survey is published; until then it is Draft.
  if ((set === 'RUNNING' || set === 'PAUSED') && !hasPublishedSurvey(surveys)) set = null;
  const derived: ProjectStatusName | null = surveys.some((s) => s.status === 'LIVE')
    ? 'RUNNING'
    : surveys.some((s) => s.status === 'PAUSED')
      ? 'PAUSED'
      : // Invoicing (ADR 0070): fieldwork is over everywhere and at least one survey is being invoiced.
        surveys.length > 0 && surveys.every((s) => s.status === 'CLOSED' || s.status === 'INVOICING')
        ? surveys.some((s) => s.status === 'INVOICING')
          ? 'INVOICING'
          : 'COMPLETED'
        : null;
  if (set === 'RUNNING' || set === 'PAUSED' || set === 'COMPLETED' || set === 'INVOICING') return set;
  return derived ?? set ?? 'DRAFT';
}

/** The survey a project link opens: the most recently changed one, and whether it has been published. */
export function openSurvey(surveys: Array<{ id: string; updatedAt: Date; liveVersionId: string | null }>) {
  const s = [...surveys].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
  return s ? { id: s.id, published: !!s.liveVersionId } : null;
}

export class ProjectsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  async list(user: AuthUser) {
    const projects = await this.prisma.project.findMany({
      where: this.access.projects(user),
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { surveys: { where: { deletedAt: null } }, vendors: { where: { deletedAt: null } } } },
        surveys: { where: { deletedAt: null }, select: { id: true, status: true, updatedAt: true, liveVersionId: true } },
      },
    });
    return projects.map(({ surveys, ...p }) => ({
      ...p,
      statusSet: p.status ?? null,
      status: projectStatus(p.status, surveys),
      published: hasPublishedSurvey(surveys),
      // Last change to the project or its surveys, for "recently updated" sorting.
      updatedAt: new Date(Math.max(p.createdAt.getTime(), ...surveys.map((x) => x.updatedAt.getTime()))).toISOString(),
      // Kunal (2026-12-16): the project link on the dashboard opens its survey straight away: the question
      // list while it is a draft, its links once it is live. The most recently changed survey is the one.
      openSurvey: openSurvey(surveys),
    }));
  }

  async setStatus(user: AuthUser, id: string, body: unknown) {
    const { status } = parseBody(statusSchema, body);
    const project = await this.prisma.project.findFirst({
      where: { id, ...this.access.projects(user) },
      include: { surveys: { where: { deletedAt: null }, select: { status: true } } },
    });
    if (!project) throw new NotFoundException('Project not found');
    if ((status === 'RUNNING' || status === 'PAUSED') && !hasPublishedSurvey(project.surveys))
      throw new ConflictException('A project goes Live when one of its surveys is published. Publish a survey first.');
    await this.prisma.project.update({ where: { id }, data: { status } });
    await this.audit.record(user, 'project.status', 'project', id, { before: project.status ?? null, after: status });
    return this.get(user, id);
  }

  /** A client company of this organization (Companies page), or 404. */
  private async clientCompany(user: AuthUser, clientId: string) {
    const c = await this.prisma.company.findFirst({
      where: { id: clientId, tenantId: user.tenantId, kind: { in: ['CLIENT', 'BOTH'] }, deletedAt: null },
    });
    if (!c) throw new NotFoundException('That client is not in your company list');
    return c;
  }

  async create(user: AuthUser, body: unknown) {
    const parsed = parseBody(createSchema, body);
    const company = parsed.clientId ? await this.clientCompany(user, parsed.clientId) : null;
    const input = { ...parsed, ...(company ? { client: company.name, clientId: company.id } : {}) };
    const project = await this.prisma.project.create({
      // A member who only sees assigned projects is added to the project they create.
      data: {
        ...input,
        tenantId: user.tenantId,
        ...(isScoped(user) ? { members: { create: { userId: user.id, tenantId: user.tenantId } } } : {}),
      },
    });
    await this.audit.record(user, 'project.create', 'project', project.id, input);
    return project;
  }

  /** Choose the project's client from the company list (null = no client). */
  async setClient(user: AuthUser, id: string, body: unknown) {
    const { clientId } = parseBody(clientSchema, body);
    const project = await this.prisma.project.findFirst({ where: { id, ...this.access.projects(user) } });
    if (!project) throw new NotFoundException('Project not found');
    const company = clientId ? await this.clientCompany(user, clientId) : null;
    const updated = await this.prisma.project.update({
      where: { id },
      data: { clientId: company?.id ?? null, client: company?.name ?? null },
    });
    await this.audit.record(user, 'project.client', 'project', id, { before: project.client, after: updated.client });
    return { id, client: updated.client, clientId: updated.clientId };
  }

  /** Set the project's category (B2B, B2C, Healthcare; null = none). */
  async setCategory(user: AuthUser, id: string, body: unknown) {
    const { category } = parseBody(categorySchema, body);
    const project = await this.prisma.project.findFirst({ where: { id, ...this.access.projects(user) } });
    if (!project) throw new NotFoundException('Project not found');
    await this.prisma.project.update({ where: { id }, data: { category } });
    await this.audit.record(user, 'project.category', 'project', id, { before: project.category, after: category });
    return { id, category };
  }

  async get(user: AuthUser, id: string) {
    const project = await this.prisma.project.findFirst({
      where: { id, ...this.access.projects(user) },
      include: {
        surveys: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' } },
        vendors: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'asc' },
          select: { id: true, name: true, code: true, redirectMode: true, integration: true },
        },
      },
    });
    if (!project) throw new NotFoundException('Project not found');
    return {
      ...project,
      statusSet: project.status ?? null,
      status: projectStatus(project.status, project.surveys),
      published: hasPublishedSurvey(project.surveys),
    };
  }

  /**
   * Soft delete: the project, its surveys and vendors disappear from the studio and their links
   * stop working; responses, audit trail and logs are kept. Live surveys must be closed first.
   */
  async remove(user: AuthUser, id: string) {
    const project = await this.prisma.project.findFirst({
      where: { id, ...this.access.projects(user) },
      include: { surveys: { where: { deletedAt: null } } },
    });
    if (!project) throw new NotFoundException('Project not found');
    if (project.surveys.some((s) => s.status === 'LIVE'))
      throw new ConflictException('Close or pause the live surveys in this project first');
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.survey.updateMany({ where: { projectId: id, deletedAt: null }, data: { deletedAt: now } }),
      this.prisma.vendor.updateMany({ where: { projectId: id, deletedAt: null }, data: { deletedAt: now } }),
      this.prisma.project.update({ where: { id }, data: { deletedAt: now } }),
    ]);
    await this.audit.record(user, 'project.delete', 'project', id, { surveys: project.surveys.length });
  }

  async audit_(user: AuthUser, id: string) {
    const project = await this.prisma.project.findFirst({
      where: { id, ...this.access.projects(user), deletedAt: undefined },
      include: { surveys: true, vendors: true },
    });
    if (!project) throw new NotFoundException('Project not found');
    const ids = [project.id, ...project.surveys.map((s) => s.id), ...project.vendors.map((v) => v.id)];
    return this.prisma.auditEvent.findMany({
      where: { tenantId: user.tenantId, entityId: { in: ids } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }
}

/** Express routes of ProjectsController (mounted by src/http/app.ts). */
export function projectsControllerRoutes(r: Router, c: ProjectsController, kit: RouteKit) {
  r.get(
    '/api/projects',
    ...kit.route({ controller: 'ProjectsController', handler: 'list', method: 'get' }, (req) => c.list(req.user as AuthUser)),
  );
  r.post(
    '/api/projects',
    ...kit.route({ controller: 'ProjectsController', handler: 'create', method: 'post', roles: [...CAN_EDIT] }, (req) =>
      c.create(req.user as AuthUser, req.body),
    ),
  );
  r.get(
    '/api/projects/:id',
    ...kit.route({ controller: 'ProjectsController', handler: 'get', method: 'get' }, (req) => c.get(req.user as AuthUser, req.params.id)),
  );
  r.put(
    '/api/projects/:id/status',
    ...kit.route({ controller: 'ProjectsController', handler: 'setStatus', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.setStatus(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.put(
    '/api/projects/:id/client',
    ...kit.route({ controller: 'ProjectsController', handler: 'setClient', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.setClient(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.put(
    '/api/projects/:id/category',
    ...kit.route({ controller: 'ProjectsController', handler: 'setCategory', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.setCategory(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.delete(
    '/api/projects/:id',
    ...kit.route({ controller: 'ProjectsController', handler: 'remove', method: 'delete', status: 204, roles: ['ADMIN'] }, (req) =>
      c.remove(req.user as AuthUser, req.params.id),
    ),
  );
  r.get(
    '/api/projects/:id/audit',
    ...kit.route({ controller: 'ProjectsController', handler: 'audit_', method: 'get' }, (req) =>
      c.audit_(req.user as AuthUser, req.params.id),
    ),
  );
}
