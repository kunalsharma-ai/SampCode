import { BadRequestException, NotFoundException } from '../http/errors';
import type { Router } from 'express';
import type { RouteKit } from '../http/routes';
import { z } from 'zod';
import type { Prisma } from '@zapx/db';
import { SURVEY_TEMPLATES, bankBlockSchema, parseSurveyDefinition, questionSchema, themeSchema } from '@zapx/survey-schema';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { parseBody } from '../common/validation';
import type { AuthUser } from '../auth/auth.types';
import { DESIGN_IMPORT_MAX_BYTES, importDesign } from './design-import';
import { CAN_EDIT } from '../auth/decorators';

const itemSchema = z.object({
  kind: z.enum(['QUESTION', 'SURVEY', 'BLOCK', 'THEME']),
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(60).default('General'),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  content: z.unknown(),
  /** SURVEY templates: the survey theme saved with it. */
  design: z.unknown().optional(),
});
const importDesignSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  /** The file's bytes, base64. */
  data: z
    .string()
    .max(Math.ceil(DESIGN_IMPORT_MAX_BYTES / 3) * 4 + 4)
    .regex(/^[A-Za-z0-9+/]*={0,2}$/, 'Not base64'),
  /** The current design; values the file does not set are kept. */
  base: z.unknown().optional(),
});
const updateSchema = itemSchema.omit({ kind: true, content: true, design: true }).partial();

/** A survey theme (design), validated like the survey's own; null when not valid. */
export function validDesign(design: unknown): Prisma.InputJsonValue {
  const t = themeSchema.safeParse(design ?? {});
  if (!t.success)
    throw new BadRequestException(`Not a valid design: ${t.error.issues[0]?.path.join('.')} ${t.error.issues[0]?.message ?? ''}`);
  return t.data as unknown as Prisma.InputJsonValue;
}

/** Check that the content is a valid question or survey, and return its canonical form. */
export function validLibraryContent(kind: 'QUESTION' | 'SURVEY' | 'BLOCK' | 'THEME', content: unknown): Prisma.InputJsonValue {
  if (kind === 'THEME') return validDesign(content);
  if (kind === 'BLOCK') {
    const b = bankBlockSchema.safeParse(content);
    if (!b.success) throw new BadRequestException(`Not a valid block of pages: ${b.error.issues[0]?.message ?? 'invalid'}`);
    return b.data as unknown as Prisma.InputJsonValue;
  }
  if (kind === 'QUESTION') {
    const q = questionSchema.safeParse(content);
    if (!q.success) throw new BadRequestException(`Not a valid question: ${q.error.issues[0]?.message ?? 'invalid'}`);
    return q.data as unknown as Prisma.InputJsonValue;
  }
  const s = parseSurveyDefinition(content);
  if (!s.ok) throw new BadRequestException(`Not a valid survey: ${s.issues[0]?.message ?? 'invalid'}`);
  return s.definition as unknown as Prisma.InputJsonValue;
}

/**
 * Blueprint phase 1: the question bank. Questions and whole surveys saved for reuse across the
 * organization, plus the built-in survey templates.
 */
export class LibraryController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Read an external design file into a theme for preview; nothing is saved until the person applies it. */
  async importDesign(user: AuthUser, body: unknown) {
    const b = parseBody(importDesignSchema, body);
    const base = themeSchema.safeParse(b.base ?? {});
    const result = await importDesign(b.fileName, Buffer.from(b.data, 'base64'), base.success ? base.data : themeSchema.parse({}));
    await this.audit.record(user, 'library.design.import', 'library_item', 'design-import', {
      fileName: b.fileName,
      found: result.found.length,
    });
    return result;
  }

  templates() {
    return SURVEY_TEMPLATES.map(({ definition, ...t }) => ({
      ...t,
      questions: definition.pages.reduce((n, p) => n + (p.questions?.length ?? 0), 0),
    }));
  }

  list(user: AuthUser, kind?: string, q?: string) {
    const where: Prisma.LibraryItemWhereInput = { tenantId: user.tenantId };
    if (kind === 'QUESTION' || kind === 'SURVEY' || kind === 'BLOCK' || kind === 'THEME') where.kind = kind;
    const text = q?.trim().slice(0, 100);
    if (text)
      where.OR = [
        { name: { contains: text, mode: 'insensitive' } },
        { category: { contains: text, mode: 'insensitive' } },
        // Prisma hands a list value that starts with $ to MongoDB as a field name, which is an error or finds nothing.
        ...(text.startsWith('$') ? [] : [{ tags: { has: text } }]),
      ];
    return this.prisma.libraryItem.findMany({ where, orderBy: [{ category: 'asc' }, { name: 'asc' }], take: 500 });
  }

  async create(user: AuthUser, body: unknown) {
    const b = parseBody(itemSchema, body);
    const content = validLibraryContent(b.kind, b.content);
    const item = await this.prisma.libraryItem.create({
      data: {
        tenantId: user.tenantId,
        kind: b.kind,
        name: b.name,
        category: b.category,
        tags: [...new Set(b.tags)],
        content,
        ...(b.kind === 'SURVEY' && b.design !== undefined ? { design: validDesign(b.design) } : {}),
        createdById: user.id,
      },
    });
    await this.audit.record(user, 'library.create', 'library_item', item.id, { kind: b.kind, name: b.name });
    return item;
  }

  async update(user: AuthUser, id: string, body: unknown) {
    const b = parseBody(updateSchema, body);
    await this.find(user, id);
    const item = await this.prisma.libraryItem.update({
      where: { id },
      data: { ...b, ...(b.tags ? { tags: [...new Set(b.tags)] } : {}) },
    });
    await this.audit.record(user, 'library.update', 'library_item', id, b);
    return item;
  }

  async remove(user: AuthUser, id: string) {
    const item = await this.find(user, id);
    await this.prisma.libraryItem.delete({ where: { id } });
    await this.audit.record(user, 'library.delete', 'library_item', id, { name: item.name });
  }

  private async find(user: AuthUser, id: string) {
    const item = await this.prisma.libraryItem.findFirst({ where: { id, tenantId: user.tenantId } });
    if (!item) throw new NotFoundException('Question bank item not found');
    return item;
  }
}

/** Express routes of LibraryController (mounted by src/http/app.ts). */
export function libraryControllerRoutes(r: Router, c: LibraryController, kit: RouteKit) {
  r.get(
    '/api/library/templates',
    ...kit.route({ controller: 'LibraryController', handler: 'templates', method: 'get' }, () => c.templates()),
  );
  r.get(
    '/api/library',
    ...kit.route({ controller: 'LibraryController', handler: 'list', method: 'get' }, (req) =>
      c.list(req.user as AuthUser, req.query.kind as string, req.query.q as string),
    ),
  );
  r.post(
    '/api/library',
    ...kit.route({ controller: 'LibraryController', handler: 'create', method: 'post', roles: [...CAN_EDIT] }, (req) =>
      c.create(req.user as AuthUser, req.body),
    ),
  );
  r.post(
    '/api/library/designs/import',
    ...kit.route({ controller: 'LibraryController', handler: 'importDesign', method: 'post', status: 200, roles: [...CAN_EDIT] }, (req) =>
      c.importDesign(req.user as AuthUser, req.body),
    ),
  );
  r.put(
    '/api/library/:id',
    ...kit.route({ controller: 'LibraryController', handler: 'update', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.update(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.delete(
    '/api/library/:id',
    ...kit.route({ controller: 'LibraryController', handler: 'remove', method: 'delete', status: 204, roles: [...CAN_EDIT] }, (req) =>
      c.remove(req.user as AuthUser, req.params.id),
    ),
  );
}
