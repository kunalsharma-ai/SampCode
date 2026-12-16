import { HttpException, NotFoundException } from '../http/errors';
import type { Router } from 'express';
import type { RouteKit } from '../http/routes';
import { z } from 'zod';
import type { Prisma } from '@zapx/db';
import { glossaryFor, textKeys } from '@zapx/logic-engine';
import { parsePresentation, parseSurveyDefinition, type Presentation } from '@zapx/survey-schema';
import { parseBody } from '../common/validation';
import { type AuditService } from '../common/audit.service';
import { type PrismaService } from '../common/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { CAN_EDIT } from '../auth/decorators';
import { AiError, type AiProvider } from '../ai/ai-provider';
import { notConfigured } from '../ai/claude.provider';
import { type AiGateway } from '../ai/ai-gateway';
import { type SurveysService } from './surveys.service';
import { integration } from '../platform/integrations';
import { config } from '../config';
import { googleTranslate } from './google-translate';

const translateSchema = z.object({
  language: z.string().min(2).max(35),
  /** Which texts to translate: everything missing or outdated (default), or the listed keys. */
  keys: z.array(z.string().max(200)).max(2000).optional(),
  /** Who translates: Claude (default, through the AI gateway) or Google Translate (2026-12-16). */
  engine: z.enum(['ai', 'google']).optional(),
});

/** Texts per model request; keeps answers well under the output limit. */
const BATCH = 120;

/**
 * AI translation of the draft's texts. Results are stored as `machine` translations: a language
 * cannot be offered to respondents (or published) until a person has reviewed every text.
 */
export class TranslateController {
  constructor(
    private readonly ai: AiProvider,
    private readonly gateway: AiGateway,
    private readonly surveys: SurveysService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Which automatic translators this installation and organization can use. */
  async engines(user: AuthUser) {
    const blocked = await this.blocksExternal(user.tenantId);
    return {
      ai: this.gateway.configured,
      google: integration('googletranslate').enabled && !blocked,
      googleBlocked: integration('googletranslate').enabled && blocked,
    };
  }

  private async blocksExternal(tenantId: string) {
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { blockExternalProcessors: true } });
    return !!t?.blockExternalProcessors;
  }

  async translate(user: AuthUser, id: string, body: unknown) {
    const input = parseBody(translateSchema, body);
    const engine = input.engine ?? 'ai';
    if (engine === 'google') {
      if (!integration('googletranslate').enabled)
        throw new HttpException(
          {
            message:
              'Google Translate is not connected yet. An administrator adds the API key in Settings > Integrations > Google Translate.',
            code: 'google_not_configured',
          },
          503,
        );
      if (await this.blocksExternal(user.tenantId))
        throw new HttpException(
          { message: 'Your organization blocks processors outside this deployment (Settings > Data governance).', code: 'blocked' },
          403,
        );
    } else if (!this.gateway.configured) throw toHttp(notConfigured());
    const draft = await this.surveys.draft(user, id);
    const def = parseSurveyDefinition(draft.definition);
    const pres = parsePresentation(draft.presentation);
    if (!def.ok || !pres.ok) throw new HttpException('Fix the draft before translating it.', 422);
    const lang = pres.presentation.languages.find((l) => l.tag === input.language);
    if (!lang) throw new NotFoundException('Add the language first.');

    const all = textKeys(def.definition, pres.presentation);
    const wanted = input.keys
      ? all.filter((k) => input.keys!.includes(k.key))
      : all.filter((k) => {
          const e = lang.texts[k.key];
          return !e || !e.text.trim() || e.source !== k.source;
        });
    const results: Record<string, { text: string; source: string }> = {};
    let model = engine === 'google' ? 'Google Translate' : this.gateway.modelFor('translate');
    if (engine === 'google') {
      const done = await googleTranslate(integration('googletranslate').values.apiKey!, config().GOOGLE_TRANSLATE_API_BASE, {
        from: def.definition.language,
        to: lang.tag,
        items: wanted.map((k) => ({ key: k.key, text: k.source })),
      });
      for (const k of wanted) if (done[k.key]) results[k.key] = { text: done[k.key]!, source: k.source };
    }
    const terms = (await this.prisma.glossaryTerm.findMany({ where: { tenantId: user.tenantId, language: lang.tag } })).map((t) => ({
      source: t.source,
      target: t.target,
      ...(t.note ? { note: t.note } : {}),
    }));
    const actor = { tenantId: user.tenantId, userId: user.id };
    for (let i = 0; engine === 'ai' && i < wanted.length; i += BATCH) {
      const batch = wanted.slice(i, i + BATCH);
      // Survey texts are the product being translated, so they are not redacted.
      const r = await this.gateway
        .run(
          'translate',
          actor,
          (m) =>
            this.ai.translate(
              {
                from: { tag: def.definition.language, name: pres.presentation.sourceLanguageName ?? def.definition.language },
                to: { tag: lang.tag, name: lang.name },
                surveyTitle: def.definition.title,
                items: batch.map((k) => ({ key: k.key, text: k.source, context: k.context })),
                glossary: glossaryFor(
                  batch.map((k) => k.source),
                  terms,
                ),
              },
              m,
            ),
          { surveyId: id },
        )
        .catch((e: unknown) => {
          throw toHttp(e);
        });
      model = r.model;
      for (const k of batch) {
        const text = r.translations[k.key];
        if (typeof text === 'string' && text.trim()) results[k.key] = { text: text.slice(0, 10000), source: k.source };
      }
    }

    // Merge into the latest presentation so concurrent edits to other texts are kept.
    const saved = await this.prisma.$transaction(async (tx) => {
      // In a MongoDB transaction a concurrent update of this version makes the update below
      // conflict, and the transaction runs again on the fresh document (PostgreSQL used FOR UPDATE).
      const fresh = await tx.surveyVersion.findUniqueOrThrow({ where: { id: draft.id } });
      const latest = parsePresentation(fresh.presentation);
      const next: Presentation = latest.ok ? latest.presentation : pres.presentation;
      const target = next.languages.find((l) => l.tag === lang.tag);
      if (!target) throw new NotFoundException('The language was removed while translating.');
      for (const [key, v] of Object.entries(results)) target.texts[key] = { ...v, status: 'machine' };
      return tx.surveyVersion.update({ where: { id: draft.id }, data: { presentation: next as unknown as Prisma.InputJsonValue } });
    });
    await this.audit.record(user, engine === 'google' ? 'survey.translate.google' : 'survey.translate.ai', 'survey', id, {
      language: lang.tag,
      requested: wanted.length,
      translated: Object.keys(results).length,
      model,
    });
    return {
      requested: wanted.length,
      translated: Object.keys(results).length,
      model,
      version: saved,
      check: this.surveys.check(saved.definition, saved.presentation),
    };
  }
}

function toHttp(e: unknown): unknown {
  if (e instanceof AiError) return new HttpException({ message: e.message, code: e.code }, e.status);
  return e;
}

/** Express routes of TranslateController (mounted by src/http/app.ts). */
export function translateControllerRoutes(r: Router, c: TranslateController, kit: RouteKit) {
  r.get(
    '/api/surveys/:id/translate/engines',
    ...kit.route({ controller: 'TranslateController', handler: 'engines', method: 'get' }, (req) => c.engines(req.user as AuthUser)),
  );
  r.post(
    '/api/surveys/:id/translate',
    ...kit.route(
      {
        controller: 'TranslateController',
        handler: 'translate',
        method: 'post',
        roles: [...CAN_EDIT],
        throttle: { limit: 10, ttl: 60_000 },
      },
      (req) => c.translate(req.user as AuthUser, req.params.id, req.body),
    ),
  );
}
