/**
 * Skip logic (Kunal 2026-12-26): "when this answer is chosen, skip to a later question, page or the
 * end". The engine has one way to hide things, display conditions, so a skip rule is written as the
 * clause `not selected(Q1, 2, 3)` added to the display condition of every question and page it jumps
 * over. Nothing new has to run in the engine, the live renderer or the offline CAPI app, and the
 * logic stays readable on each skipped item. Removing the rule takes that exact clause out again.
 */
import type { Question, SurveyDefinition } from '@zapx/survey-schema';
import { parse } from './expression.js';

/** Where a skip lands: the next question shown after the jump, the start of a page, or the end. */
export type SkipTarget = { kind: 'question'; id: string } | { kind: 'page'; id: string } | { kind: 'end' };

/** One skip rule found on the survey: the codes that trigger it and what it hides. */
export interface SkipRule {
  /** The clause as written on the skipped items, e.g. `not selected(Q1, 2)`. */
  clause: string;
  source: string;
  codes: number[];
  /** Pages hidden as a whole (by id). */
  pages: string[];
  /** Questions hidden one by one (by id). */
  questions: string[];
}

export type SkipSourceQuestion = Extract<Question, { type: 'single' | 'multi' }>;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function skipClause(source: string, codes: number[]): string {
  const sorted = [...new Set(codes)].sort((a, b) => a - b);
  return `not selected(${source}, ${sorted.join(', ')})`;
}

/** True when `a and b` would change the meaning of `a` without brackets (its top level is `or`). */
function needsBrackets(expr: string): boolean {
  try {
    const ast = parse(expr);
    return ast.kind === 'binary' && ast.op === 'or';
  } catch {
    return true;
  }
}

/** Add a clause to a condition with `and` (a condition that already has it is left as it is). */
export function andClause(condition: string | undefined, clause: string): string {
  const own = condition?.trim();
  if (!own) return clause;
  if (hasClause(own, clause)) return own;
  return `${needsBrackets(own) ? `(${own})` : own} and ${clause}`;
}

function hasClause(condition: string, clause: string): boolean {
  return new RegExp(`(^|[\\s(])${escapeRe(clause)}($|[\\s)])`).test(condition);
}

/** Take a clause written by {@link andClause} out of a condition; undefined when nothing is left. */
export function removeClause(condition: string | undefined, clause: string): string | undefined {
  if (!condition) return condition;
  const c = escapeRe(clause);
  let out = condition.trim();
  if (out === clause) return undefined;
  out = out.replace(new RegExp(`\\s+and\\s+${c}(?=$|[\\s)])`), '');
  out = out.replace(new RegExp(`(^|\\()${c}\\s+and\\s+`), '$1');
  out = out.trim();
  // `(A or B)` left over from andClause: drop the brackets it added.
  const m = /^\((.*)\)$/.exec(out);
  if (m && balanced(m[1]!)) out = m[1]!.trim();
  return out === '' ? undefined : out;
}

function balanced(s: string): boolean {
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')' && --depth < 0) return false;
  }
  return depth === 0;
}

/** The questions and pages a jump from `source` to `target` passes over. */
export function skippedBy(def: SurveyDefinition, source: string, target: SkipTarget): { pages: string[]; questions: string[] } {
  const pi = def.pages.findIndex((p) => p.questions.some((q) => q.id === source));
  if (pi < 0) return { pages: [], questions: [] };
  const qi = def.pages[pi]!.questions.findIndex((q) => q.id === source);
  // Position (page, question) of the first item NOT skipped; question -1 means the whole page.
  let end: { page: number; question: number };
  if (target.kind === 'end') end = { page: def.pages.length, question: -1 };
  else if (target.kind === 'page') end = { page: def.pages.findIndex((p) => p.id === target.id), question: -1 };
  else {
    const tp = def.pages.findIndex((p) => p.questions.some((q) => q.id === target.id));
    end = { page: tp, question: tp < 0 ? -1 : def.pages[tp]!.questions.findIndex((q) => q.id === target.id) };
  }
  if (end.page < 0 || end.page < pi || (end.page === pi && end.question !== -1 && end.question <= qi)) return { pages: [], questions: [] };
  const pages: string[] = [];
  const questions: string[] = [];
  const srcPage = def.pages[pi]!;
  const srcStop = end.page === pi ? end.question : srcPage.questions.length;
  for (let i = qi + 1; i < srcStop; i++) questions.push(srcPage.questions[i]!.id);
  for (let p = pi + 1; p < end.page; p++) pages.push(def.pages[p]!.id);
  if (end.page > pi && end.page < def.pages.length && end.question > 0) {
    const tp = def.pages[end.page]!;
    for (let i = 0; i < end.question; i++) questions.push(tp.questions[i]!.id);
  }
  return { pages, questions };
}

/** Add a skip rule: hide everything between `source` and `target` when one of `codes` is chosen. */
export function addSkipRule(def: SurveyDefinition, source: string, codes: number[], target: SkipTarget): SurveyDefinition {
  if (codes.length === 0) return def;
  const clause = skipClause(source, codes);
  const hit = skippedBy(def, source, target);
  const pageSet = new Set(hit.pages);
  const qSet = new Set(hit.questions);
  if (pageSet.size === 0 && qSet.size === 0) return def;
  return {
    ...def,
    pages: def.pages.map((p) => {
      const page = pageSet.has(p.id) ? { ...p, condition: andClause(p.condition, clause) } : p;
      if (!p.questions.some((q) => qSet.has(q.id))) return page;
      return {
        ...page,
        questions: page.questions.map((q) => (qSet.has(q.id) ? ({ ...q, condition: andClause(q.condition, clause) } as Question) : q)),
      };
    }),
  };
}

/** Take a skip rule out of every page and question that carries its clause. */
export function removeSkipRule(def: SurveyDefinition, clause: string): SurveyDefinition {
  const strip = <T extends { condition?: string }>(x: T): T => {
    if (!x.condition || !hasClause(x.condition, clause)) return x;
    const condition = removeClause(x.condition, clause);
    const copy = { ...x };
    if (condition === undefined) delete copy.condition;
    else copy.condition = condition;
    return copy;
  };
  return { ...def, pages: def.pages.map((p) => ({ ...strip(p), questions: p.questions.map((q) => strip(q)) })) };
}

/** The skip rules that start at `source`, found by their clauses on later pages and questions. */
export function skipRulesFrom(def: SurveyDefinition, source: string): SkipRule[] {
  const re = new RegExp(`not selected\\(${escapeRe(source)},\\s*(-?\\d+(?:\\s*,\\s*-?\\d+)*)\\)`, 'gi');
  const rules = new Map<string, SkipRule>();
  const found = (condition: string | undefined, add: (r: SkipRule) => void) => {
    if (!condition) return;
    for (const m of condition.matchAll(re)) {
      const codes = m[1]!.split(',').map((c) => Number(c.trim()));
      const clause = m[0]!;
      let rule = rules.get(clause);
      if (!rule) rules.set(clause, (rule = { clause, source, codes, pages: [], questions: [] }));
      add(rule);
    }
  };
  for (const p of def.pages) {
    found(p.condition, (r) => r.pages.push(p.id));
    for (const q of p.questions) found(q.condition, (r) => r.questions.push(q.id));
  }
  return [...rules.values()];
}
