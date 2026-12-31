import { BadRequestException, ForbiddenException, NotFoundException } from '../http/errors';
import type { Router } from 'express';
import type { RouteKit } from '../http/routes';
import { hash } from 'bcryptjs';
import { z } from 'zod';
import { isCommonPassword } from '../auth/password-policy';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { parseBody } from '../common/validation';
import type { AuthUser } from '../auth/auth.types';
import { ACTIONS, OPTION_KEYS, periodRole, readGrid, storedGrid } from '../auth/permissions';
import { assertCurrentPassword, currentPasswordField } from '../auth/confirm-password';

/** Issue #145 keys, still accepted from older clients and read as the matching grid. */
const LEGACY_KEYS = ['survey.create', 'survey.edit', 'survey.publish', 'survey.delete', 'data.export', 'reportal.manage'] as const;
/** ADR 0072: the per-option grid, e.g. {surveys: ['view', 'edit'], companies: []}; null = full access. */
const accessSchema = z.partialRecord(z.enum(OPTION_KEYS), z.array(z.enum(ACTIONS)).max(3)).nullable();
const dateSchema = z.coerce.date().nullable();
const surveyIdsSchema = z.array(z.string().min(1).max(64)).max(500);

import { type PlanService } from '../plans/plan.service';
import { adoptLegacyViewerGrants } from '../viewer/legacy-grants';
import { type PasswordResetService } from '../auth/password-reset.service';

const createSchema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().email().toLowerCase(),
  password: z
    .string()
    .min(10)
    .max(200)
    .refine((p) => !isCommonPassword(p), 'This password is too common. Choose another one.'),
  role: z.enum(['ADMIN', 'PROGRAMMER', 'VIEWER', 'INTERVIEWER']),
  projectScope: z.enum(['ALL', 'ASSIGNED']).default('ALL'),
  /** ADR 0089: marks an admin or programmer as a sales person (client companies, Reports). */
  salesPerson: z.boolean().default(false),
  /** ADR 0072: what a programmer or viewer may do per option; left out or null = full access. */
  access: accessSchema.optional(),
  /** Issue #145 checkboxes (older clients); used only when `access` is left out. */
  permissions: z.array(z.enum(LEGACY_KEYS)).max(20).nullish(),
  /** ADR 0072: a viewer's or interviewer's access period; null = no limit. */
  accessStartsAt: dateSchema.optional(),
  accessExpiresAt: dateSchema.optional(),
  /** ADR 0080: the surveys a viewer may watch on the survey status dashboard (the studio asks for at least one). */
  surveyIds: surveyIdsSchema.optional(),
});

const updateSchema = z
  .object({
    role: z.enum(['ADMIN', 'PROGRAMMER', 'VIEWER', 'INTERVIEWER']).optional(),
    projectScope: z.enum(['ALL', 'ASSIGNED']).optional(),
    /** Disable (true) or re-enable (false) the member. Disabled members cannot sign in. */
    disabled: z.boolean().optional(),
    /**
     * ADR 0089: mark or unmark an admin or programmer as a sales person. ADR 0091: the studio shows this as the
     * "sales person" role, so a change needs `currentPassword` like a role change.
     */
    salesPerson: z.boolean().optional(),
    /** ADR 0072: what a programmer or viewer may do per option; null = full access. */
    access: accessSchema.optional(),
    /** Issue #145 checkboxes (older clients); used only when `access` is left out. */
    permissions: z.array(z.enum(LEGACY_KEYS)).max(20).nullable().optional(),
    /** ADR 0072: a viewer's or interviewer's access period; null = no limit. */
    accessStartsAt: dateSchema.optional(),
    accessExpiresAt: dateSchema.optional(),
    /** ADR 0080: replace the surveys a viewer may watch. */
    surveyIds: surveyIdsSchema.optional(),
    /** ADR 0076: the admin's own current password, needed when `role` (or, ADR 0091, `salesPerson`) changes. Never stored or logged. */
    currentPassword: currentPasswordField,
  })
  .refine(
    (v) =>
      v.role ||
      v.projectScope ||
      v.disabled !== undefined ||
      v.salesPerson !== undefined ||
      v.access !== undefined ||
      v.permissions !== undefined ||
      v.accessStartsAt !== undefined ||
      v.accessExpiresAt !== undefined ||
      v.surveyIds !== undefined,
    'Nothing to change',
  );

/** The grid asked for: `access` when given, else the older checkboxes, else undefined (unchanged). */
const pickedGrid = (input: { access?: unknown; permissions?: readonly string[] | null }) =>
  input.access !== undefined ? input.access : input.permissions !== undefined ? input.permissions : undefined;

/** An access period for the role: kept only for viewers and interviewers, and the end must come after the start. */
function periodFor(role: string, startsAt: Date | null, expiresAt: Date | null) {
  if (!periodRole(role)) return { accessStartsAt: null, accessExpiresAt: null };
  if (startsAt && expiresAt && expiresAt.getTime() <= startsAt.getTime())
    throw new BadRequestException('The access end date must be after its start date');
  return { accessStartsAt: startsAt, accessExpiresAt: expiresAt };
}

/** ADR 0089: only studio members (admins and programmers) can be sales people. */
export const salesRole = (role: string) => role === 'ADMIN' || role === 'PROGRAMMER';

/** A member as the API answers it: `access` is the grid (null = full access), never the raw stored value. */
function present<T extends { permissions?: unknown; role: string }>(m: T) {
  const { permissions, ...rest } = m;
  return { ...rest, access: storedGrid(m.role, permissions ?? null) };
}
/** For the audit log: the grid as stored, null = full access. */
const gridOf = (role: string, stored: unknown) => (stored === null || stored === undefined ? null : storedGrid(role, readGrid(stored)));

export const USER_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  salesPerson: true,
  projectScope: true,
  permissions: true,
  accessStartsAt: true,
  accessExpiresAt: true,
  disabledAt: true,
  ssoSubject: true,
  scimExternalId: true,
  createdAt: true,
} as const;
const SELECT = USER_SELECT;

/**
 * Admins always see every project; programmers choose all or assigned projects; viewers (ADR 0080) only ever see
 * the surveys picked for them.
 */
export const scopeFor = (role: string, scope: 'ALL' | 'ASSIGNED') =>
  role === 'VIEWER' ? 'ASSIGNED' : role === 'PROGRAMMER' ? scope : 'ALL';

/** Team members within the caller's tenant. Admins only. */
export class UsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly plans: PlanService,
    private readonly resets: PasswordResetService,
  ) {}

  /**
   * One-time link for a member to set a new password (security fix after the handbook review).
   * The link is returned once for the administrator to pass on and, when email is set up, also
   * emailed to the member. It voids the member's older links; their current password keeps
   * working until the link is used.
   */
  async resetLink(user: AuthUser, id: string) {
    const member = await this.prisma.user.findFirst({ where: { id, tenantId: user.tenantId } });
    if (!member) throw new NotFoundException('Member not found');
    if (member.disabledAt) throw new BadRequestException('Enable this member before resetting their password');
    if (id === user.id) throw new BadRequestException('Change your own password in your profile instead');
    const link = await this.resets.create(member, user.id);
    const emailed = await this.resets.email({ email: member.email, name: member.name }, link.url, link.expiresAt, true);
    await this.audit.record(user, 'user.password_reset_link', 'user', id, { emailed });
    return { url: link.url, expiresAt: link.expiresAt, emailed };
  }

  async list(user: AuthUser) {
    await adoptLegacyViewerGrants(this.prisma, user.tenantId);
    const rows = await this.prisma.user.findMany({
      where: { tenantId: user.tenantId },
      select: { ...SELECT, _count: { select: { projects: true } }, viewerSurveys: { select: { surveyId: true } } },
      orderBy: { createdAt: 'asc' },
    });
    // Viewers (ADR 0080, ADR 0085): the surveys ticked for them, for the survey list on Users & permissions.
    // Interviewers (ADR 0082): the surveys assigned to them, which their mobile app lists.
    const interviewerIds = rows.filter((r) => r.role === 'INTERVIEWER').map((r) => r.id);
    const assignments = interviewerIds.length
      ? await this.prisma.capiAssignment.findMany({
          where: { tenantId: user.tenantId, interviewerId: { in: interviewerIds }, active: true, survey: { deletedAt: null } },
          select: { interviewerId: true, surveyId: true },
        })
      : [];
    return rows.map(({ viewerSurveys, ...r }) => ({
      ...present(r),
      ...(r.role === 'VIEWER' ? { surveyIds: viewerSurveys.map((v) => v.surveyId) } : {}),
      ...(r.role === 'INTERVIEWER' ? { surveyIds: assignments.filter((a) => a.interviewerId === r.id).map((a) => a.surveyId) } : {}),
    }));
  }

  /**
   * Every survey of the organization with its status, for picking the surveys a viewer may watch (ADR 0080).
   * Archived and deleted surveys are left out.
   */
  async surveyOptions(user: AuthUser) {
    return this.prisma.survey.findMany({
      where: { tenantId: user.tenantId, deletedAt: null, archivedAt: null },
      select: { id: true, name: true, status: true, liveVersionId: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });
  }

  /**
   * Give a viewer exactly these surveys (ADR 0080, ADR 0085). Each pick is stored per survey, so other surveys of
   * the same project stay hidden; any project membership the member had is removed. Returns the survey ids kept.
   */
  private async setViewerSurveys(user: AuthUser, memberId: string, surveyIds: readonly string[]) {
    const wanted = [...new Set(surveyIds)];
    const surveys = await this.prisma.survey.findMany({
      where: { tenantId: user.tenantId, deletedAt: null, id: { in: wanted } },
      select: { id: true },
    });
    if (surveys.length !== wanted.length) throw new BadRequestException('One of the chosen surveys does not exist');
    const keep = surveys.map((s) => s.id);
    await this.prisma.projectMember.deleteMany({ where: { userId: memberId, tenantId: user.tenantId } });
    await this.prisma.surveyViewer.deleteMany({ where: { userId: memberId, tenantId: user.tenantId, surveyId: { notIn: keep } } });
    for (const surveyId of keep)
      await this.prisma.surveyViewer.upsert({
        where: { surveyId_userId: { surveyId, userId: memberId } },
        update: {},
        create: { surveyId, userId: memberId, tenantId: user.tenantId, addedById: user.id },
      });
    return keep;
  }

  /**
   * Assign an interviewer exactly these surveys (ADR 0082): the same interviewer assignments the survey's
   * Interviewers tab manages, so their mobile app lists them. Surveys left out are unassigned (their
   * interviews stay). Returns the survey ids kept.
   */
  private async setInterviewerSurveys(user: AuthUser, memberId: string, surveyIds: readonly string[]) {
    const wanted = [...new Set(surveyIds)];
    const surveys = await this.prisma.survey.findMany({
      where: { tenantId: user.tenantId, deletedAt: null, id: { in: wanted } },
      select: { id: true },
    });
    if (surveys.length !== wanted.length) throw new BadRequestException('One of the chosen surveys does not exist');
    await this.prisma.capiAssignment.updateMany({
      where: { tenantId: user.tenantId, interviewerId: memberId, active: true, surveyId: { notIn: wanted } },
      data: { active: false },
    });
    for (const surveyId of wanted)
      await this.prisma.capiAssignment.upsert({
        where: { surveyId_interviewerId: { surveyId, interviewerId: memberId } },
        update: { active: true },
        create: { tenantId: user.tenantId, surveyId, interviewerId: memberId },
      });
    return wanted;
  }

  private surveysFor(user: AuthUser, role: string, memberId: string, surveyIds: readonly string[]) {
    return role === 'INTERVIEWER'
      ? this.setInterviewerSurveys(user, memberId, surveyIds)
      : this.setViewerSurveys(user, memberId, surveyIds);
  }

  async create(user: AuthUser, body: unknown) {
    const input = parseBody(createSchema, body);
    if (await this.prisma.user.findUnique({ where: { email: input.email } }))
      throw new ForbiddenException('An account with this email already exists');
    await this.plans.assertSeat(user.tenantId, input.role);
    const created = await this.prisma.user.create({
      data: {
        tenantId: user.tenantId,
        email: input.email,
        name: input.name,
        role: input.role,
        salesPerson: input.salesPerson && salesRole(input.role),
        projectScope: scopeFor(input.role, input.projectScope),
        permissions: storedGrid(input.role, pickedGrid(input)) ?? null,
        ...periodFor(input.role, input.accessStartsAt ?? null, input.accessExpiresAt ?? null),
        passwordHash: await hash(input.password, 10),
      },
      select: SELECT,
    });
    const surveyIds =
      created.role === 'VIEWER' || (created.role === 'INTERVIEWER' && input.surveyIds?.length)
        ? await this.surveysFor(user, created.role, created.id, input.surveyIds ?? [])
        : undefined;
    await this.audit.record(user, 'user.create', 'user', created.id, {
      email: created.email,
      role: created.role,
      salesPerson: created.salesPerson,
      projectScope: created.projectScope,
      access: gridOf(created.role, created.permissions),
      accessStartsAt: created.accessStartsAt,
      accessExpiresAt: created.accessExpiresAt,
      ...(surveyIds ? { surveyIds } : {}),
    });
    return { ...present(created), ...(surveyIds ? { surveyIds } : {}) };
  }

  /** Change a member's role or project access. Applies to their next request (the guard reads it fresh). */
  async update(user: AuthUser, id: string, body: unknown) {
    const input = parseBody(updateSchema, body);
    const before = await this.prisma.user.findFirst({ where: { id, tenantId: user.tenantId } });
    if (!before) throw new NotFoundException('Member not found');
    if (id === user.id && input.role && input.role !== 'ADMIN') throw new BadRequestException('You cannot remove your own admin role');
    if (id === user.id && input.disabled) throw new BadRequestException('You cannot disable yourself');
    const role = input.role ?? before.role;
    if (input.salesPerson && !salesRole(role)) throw new BadRequestException('Only admins and programmers can be sales people');
    // A sales person who becomes a viewer or interviewer stops being one.
    const salesPerson = salesRole(role) ? (input.salesPerson ?? before.salesPerson) : false;
    // ADR 0091: "sales person" is a role on Users & permissions, so becoming or stopping being one is a role change too.
    const roleChanged = role !== before.role || (input.salesPerson !== undefined && salesPerson !== before.salesPerson);
    // ADR 0076: a role change is confirmed with the admin's own current password (checked before anything else changes).
    if (roleChanged) await assertCurrentPassword(this.prisma, user, input.currentPassword, 'Changing a role');
    const projectScope = scopeFor(role, input.projectScope ?? before.projectScope);
    const disabledAt = input.disabled === undefined ? before.disabledAt : input.disabled ? (before.disabledAt ?? new Date()) : null;
    // The grid belongs to programmers and viewers; a role change keeps it only while it still applies.
    const picked = pickedGrid(input);
    const permissions = storedGrid(role, picked !== undefined ? picked : (before.permissions ?? null));
    // The access period belongs to viewers and interviewers; another role drops it.
    const period = periodFor(
      role,
      input.accessStartsAt !== undefined ? input.accessStartsAt : before.accessStartsAt,
      input.accessExpiresAt !== undefined ? input.accessExpiresAt : before.accessExpiresAt,
    );
    if (input.surveyIds !== undefined && role !== 'VIEWER' && role !== 'INTERVIEWER')
      throw new BadRequestException('Only viewers and interviewers get a list of surveys here');
    if (
      id === user.id &&
      (picked !== undefined || input.accessStartsAt !== undefined || input.accessExpiresAt !== undefined || input.surveyIds !== undefined)
    )
      throw new BadRequestException('You cannot change your own permissions or access period');
    // Re-enabling, or moving between interviewer and studio seats, takes a seat of the new kind.
    const kind = (r: string) => (r === 'INTERVIEWER' ? 'i' : 's');
    if (!disabledAt && (before.disabledAt || kind(role) !== kind(before.role))) await this.plans.assertSeat(user.tenantId, role);
    const updated = await this.prisma.user.update({
      where: { id },
      data: { role, salesPerson, projectScope, disabledAt, permissions: permissions ?? null, ...period },
      select: SELECT,
    });
    // A member who stops being a viewer loses the surveys picked for them as a viewer (ADR 0085).
    if (before.role === 'VIEWER' && role !== 'VIEWER')
      await this.prisma.surveyViewer.deleteMany({ where: { tenantId: user.tenantId, userId: id } });
    // ADR 0080: the surveys a viewer may watch, replaced as a whole.
    const surveyIds = input.surveyIds !== undefined ? await this.surveysFor(user, role, id, input.surveyIds) : undefined;
    await this.audit.record(
      user,
      surveyIds !== undefined && input.role === undefined && picked === undefined && input.disabled === undefined
        ? 'user.surveys_update'
        : input.disabled !== undefined
          ? input.disabled
            ? 'user.disable'
            : 'user.enable'
          : roleChanged
            ? role !== before.role
              ? 'user.update'
              : 'user.sales_person_update'
            : picked !== undefined
              ? 'user.permissions_update'
              : input.accessStartsAt !== undefined || input.accessExpiresAt !== undefined
                ? 'user.access_period_update'
                : 'user.update',
      'user',
      id,
      {
        before: {
          role: before.role,
          salesPerson: before.salesPerson,
          projectScope: before.projectScope,
          disabled: !!before.disabledAt,
          access: gridOf(before.role, before.permissions),
          accessStartsAt: before.accessStartsAt,
          accessExpiresAt: before.accessExpiresAt,
        },
        after: {
          role,
          salesPerson,
          projectScope,
          disabled: !!disabledAt,
          access: permissions,
          ...period,
          ...(surveyIds ? { surveyIds } : {}),
        },
      },
    );
    return { ...present(updated), ...(surveyIds ? { surveyIds } : {}) };
  }
}

/** Express routes of UsersController (mounted by src/http/app.ts). */
export function usersControllerRoutes(r: Router, c: UsersController, kit: RouteKit) {
  r.post(
    '/api/users/:id/password-reset',
    ...kit.route({ controller: 'UsersController', handler: 'resetLink', method: 'post', status: 201, roles: ['ADMIN'] }, (req) =>
      c.resetLink(req.user as AuthUser, req.params.id),
    ),
  );
  r.get(
    '/api/users/survey-options',
    ...kit.route({ controller: 'UsersController', handler: 'surveyOptions', method: 'get', roles: ['ADMIN'] }, (req) =>
      c.surveyOptions(req.user as AuthUser),
    ),
  );
  r.get(
    '/api/users',
    ...kit.route({ controller: 'UsersController', handler: 'list', method: 'get', roles: ['ADMIN'] }, (req) =>
      c.list(req.user as AuthUser),
    ),
  );
  r.post(
    '/api/users',
    ...kit.route({ controller: 'UsersController', handler: 'create', method: 'post', roles: ['ADMIN'] }, (req) =>
      c.create(req.user as AuthUser, req.body),
    ),
  );
  r.patch(
    '/api/users/:id',
    ...kit.route({ controller: 'UsersController', handler: 'update', method: 'patch', roles: ['ADMIN'] }, (req) =>
      c.update(req.user as AuthUser, req.params.id, req.body),
    ),
  );
}
