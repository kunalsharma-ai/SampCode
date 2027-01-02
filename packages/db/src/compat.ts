/**
 * PostgreSQL row semantics on MongoDB.
 *
 * On PostgreSQL every row has every column, so an optional field nobody set is NULL, and the code
 * finds such rows with `{ field: null }` (for example `deletedAt: null`). Prisma's MongoDB
 * connector leaves an unset optional field out of the document, and `{ field: null }` does not match
 * a missing field. So every create through this client writes `null` for the optional fields it was
 * not given (in nested creates as well), and `{ field: null }` keeps meaning "not set".
 *
 * The connector also compares with aggregation expressions, where null is lower than every value:
 * `{ field: { lt: x } }` matches rows whose field is null, and so does `{ field: { not: x } }`.
 * PostgreSQL leaves NULL out of every comparison (it is neither below x nor different from it).
 * So every filter through this client is rewritten to leave out null for those comparisons, and
 * for any comparison under NOT, as PostgreSQL did.
 *
 * It also hands the text of contains, startsWith, endsWith and a case-insensitive equals to MongoDB
 * as a pattern, so "(" was an error and ".*" found everything. That text is escaped here.
 */
import { Prisma } from '@prisma/client';

type Data = Record<string, unknown>;
interface ModelInfo {
  /** Optional scalar fields without a default: name, whether it is a JSON field. */
  optional: { name: string }[];
  /** Relation field name to the related model and its foreign key fields. */
  relations: Map<string, { model: string; fks: string[]; refs: string[] }>;
  /** Optional scalar fields that can hold null (not JSON, not lists). */
  nullable: Set<string>;
}

let models: Map<string, ModelInfo> | undefined;

function info(model: string): ModelInfo | undefined {
  if (!models) {
    models = new Map();
    for (const m of Prisma.dmmf.datamodel.models) {
      const relations = new Map<string, { model: string; fks: string[]; refs: string[] }>();
      for (const f of m.fields)
        if (f.kind === 'object')
          relations.set(f.name, { model: f.type, fks: [...(f.relationFromFields ?? [])], refs: [...(f.relationToFields ?? [])] });
      models.set(m.name, {
        optional: m.fields
          .filter((f) => (f.kind === 'scalar' || f.kind === 'enum') && !f.isRequired && !f.isList && !f.hasDefaultValue && !f.isId)
          .map((f) => ({ name: f.name })),
        relations,
        nullable: new Set(
          m.fields
            .filter((f) => (f.kind === 'scalar' || f.kind === 'enum') && !f.isRequired && !f.isList && f.type !== 'Json')
            .map((f) => f.name),
        ),
      });
    }
  }
  return models.get(model);
}

/** Fill unset optional fields of one create input with null, and of the creates nested in it. */
export function withNulls(model: string, data: unknown): unknown {
  if (Array.isArray(data)) return data.map((d) => withNulls(model, d));
  if (!data || typeof data !== 'object') return data;
  const m = info(model);
  if (!m) return data;
  const out: Data = uncheck(m, { ...(data as Data) });
  // A create that names a relation it holds the foreign key of (connect, create) is a "checked"
  // input: it may not set the foreign key fields themselves, so those are left to Prisma. Nested
  // creates of child rows (events: { create }) are allowed in both kinds.
  const checked = Object.keys(out).some((k) => (m.relations.get(k)?.fks.length ?? 0) > 0);
  const fks = new Set([...m.relations.values()].flatMap((r) => r.fks));
  for (const f of m.optional) {
    if (out[f.name] !== undefined) continue;
    if (checked && fks.has(f.name)) continue;
    out[f.name] = null;
  }
  for (const [name, rel] of m.relations) {
    const nested = out[name];
    if (nested && typeof nested === 'object') out[name] = withNestedNulls(rel.model, nested as Data);
  }
  return out;
}

/**
 * `{ project: { connect: { id } } }` → `{ projectId: id }` when every relation the create names is
 * such a connect, so the input is "unchecked" and its other foreign keys can be written as null.
 */
function uncheck(m: ModelInfo, out: Data): Data {
  const named = Object.keys(out).filter((k) => (m.relations.get(k)?.fks.length ?? 0) > 0);
  if (!named.length) return out;
  const plan: [string, string, unknown][] = [];
  for (const k of named) {
    const rel = m.relations.get(k)!;
    const v = out[k] as Data | undefined;
    const c = v && typeof v === 'object' && Object.keys(v).length === 1 ? (v.connect as Data | undefined) : undefined;
    if (rel.fks.length !== 1 || !c || typeof c !== 'object' || Array.isArray(c)) return out;
    const keys = Object.keys(c);
    if (keys.length !== 1 || keys[0] !== rel.refs[0] || typeof c[keys[0]!] !== 'string') return out;
    plan.push([k, rel.fks[0]!, c[keys[0]!]]);
  }
  for (const [k, fk, value] of plan) {
    delete out[k];
    out[fk] = value;
  }
  return out;
}

function withNestedNulls(model: string, w: Data): Data {
  const out = { ...w };
  if (out.create !== undefined) out.create = withNulls(model, out.create);
  if (out.createMany && typeof out.createMany === 'object') {
    const cm = out.createMany as Data;
    out.createMany = { ...cm, data: withNulls(model, cm.data) };
  }
  const coc = out.connectOrCreate;
  if (coc !== undefined)
    out.connectOrCreate = (Array.isArray(coc) ? coc : [coc]).map((c: Data) => ({ ...c, create: withNulls(model, c.create) }));
  if (!Array.isArray(coc) && coc !== undefined) out.connectOrCreate = (out.connectOrCreate as Data[])[0];
  const up = out.upsert;
  if (up !== undefined) {
    const list = (Array.isArray(up) ? up : [up]).map((u: Data) => ({
      ...u,
      create: withNulls(model, u.create),
      update: u.update && typeof u.update === 'object' ? withUpdateNulls(model, u.update as Data) : u.update,
    }));
    out.upsert = Array.isArray(up) ? list : list[0];
  }
  if (out.update !== undefined) {
    const list = (Array.isArray(out.update) ? out.update : [out.update]).map((u: Data) =>
      u && typeof u === 'object' && 'data' in u ? { ...u, data: withUpdateNulls(model, u.data as Data) } : withUpdateNulls(model, u),
    );
    out.update = Array.isArray(w.update) ? list : list[0];
  }
  return out;
}

/** Nested creates inside an update's data. */
function withUpdateNulls(model: string, data: Data): Data {
  const m = info(model);
  if (!m || !data || typeof data !== 'object') return data;
  const out = { ...data };
  for (const [name, rel] of m.relations) {
    const nested = out[name];
    if (nested && typeof nested === 'object') out[name] = withNestedNulls(rel.model, nested as Data);
  }
  return out;
}

// ---- Filters --------------------------------------------------------------------------------------

const isPlain = (v: unknown): v is Data =>
  !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && Object.getPrototypeOf(v) === Object.prototype;
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);

const PATTERN_OPS = new Set(['contains', 'startsWith', 'endsWith']);

/** A scalar filter whose search text means exactly itself. */
function literalText(filter: unknown, insensitive = false): unknown {
  if (!isPlain(filter)) return filter;
  const anyCase = insensitive || filter.mode === 'insensitive';
  return Object.fromEntries(
    Object.entries(filter).map(([op, v]) => {
      if (typeof v === 'string' && (PATTERN_OPS.has(op) || (anyCase && (op === 'equals' || op === 'not'))))
        return [op, v.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')];
      return [op, op === 'not' ? literalText(v, anyCase) : v];
    }),
  );
}

/** Whether a scalar filter compares in a way that, in PostgreSQL, leaves out NULL. */
function needsGuard(filter: unknown, negated: boolean): boolean {
  if (filter === null) return false; // `field: null` itself
  if (!isPlain(filter)) return negated; // `field: value`: only under NOT does null slip in
  for (const [op, v] of Object.entries(filter)) {
    if (op === 'mode') continue;
    if (op === 'lt' || op === 'lte' || op === 'notIn') return true;
    if (op === 'not') {
      if (v === null) continue;
      return true;
    }
    if (op === 'equals' && v === null) continue;
    if (negated) return true;
  }
  return false;
}

/** The nullable fields that a where compares directly (through AND, OR and NOT, not relations). */
function comparedFields(m: ModelInfo, w: unknown, out = new Set<string>()): Set<string> {
  for (const c of asList(w)) {
    if (!isPlain(c)) continue;
    for (const [k, v] of Object.entries(c)) {
      if (k === 'AND' || k === 'OR' || k === 'NOT') comparedFields(m, v, out);
      else if (m.nullable.has(k) && v !== null && !(isPlain(v) && (v.equals === null || v.not === null) && Object.keys(v).length === 1))
        out.add(k);
    }
  }
  return out;
}

/** Rewrite a where so that null takes part in comparisons as it did in PostgreSQL. */
export function fixWhere(model: string, where: unknown): unknown {
  const m = info(model);
  if (!m || !isPlain(where)) return where;
  const out: Data = {};
  const guards: Data[] = [];
  for (const [k, v] of Object.entries(where)) {
    if (k === 'AND' || k === 'OR') {
      out[k] = Array.isArray(v) ? v.map((c) => fixWhere(model, c)) : fixWhere(model, v);
    } else if (k === 'NOT') {
      // NOT (null < x) is not true in PostgreSQL either: rows with null in a compared field stay out.
      out[k] = Array.isArray(v) ? v.map((c) => fixWhere(model, c)) : fixWhere(model, v);
      for (const f of comparedFields(m, v)) guards.push({ [f]: { not: null } });
    } else if (m.relations.has(k)) {
      const rel = m.relations.get(k)!;
      if (isPlain(v)) {
        const r: Data = {};
        for (const [op, inner] of Object.entries(v))
          r[op] = ['some', 'every', 'none', 'is', 'isNot'].includes(op) ? fixWhere(rel.model, inner) : inner;
        // A to-one relation filtered directly, without is/isNot.
        out[k] = Object.keys(v).some((op) => ['some', 'every', 'none', 'is', 'isNot'].includes(op)) ? r : fixWhere(rel.model, v);
      } else out[k] = v;
    } else {
      out[k] = literalText(v);
      if (m.nullable.has(k) && needsGuard(v, false)) guards.push({ [k]: { not: null } });
    }
  }
  if (guards.length) out.AND = [...asList(out.AND), ...guards];
  return out;
}

/** Fix the where of a query and of the relations it includes, selects or counts. */
export function fixArgs(model: string, args: unknown): unknown {
  if (!isPlain(args)) return args;
  const m = info(model);
  if (!m) return args;
  const out: Data = { ...args };
  if (out.where !== undefined) out.where = fixWhere(model, out.where);
  for (const key of ['include', 'select'] as const) {
    const sel = out[key];
    if (!isPlain(sel)) continue;
    const next: Data = {};
    for (const [k, v] of Object.entries(sel)) {
      const rel = m.relations.get(k);
      if (rel && isPlain(v)) next[k] = fixArgs(rel.model, v);
      else if (k === '_count' && isPlain(v) && isPlain(v.select)) {
        const counted: Data = {};
        for (const [ck, cv] of Object.entries(v.select)) {
          const r = m.relations.get(ck);
          counted[ck] = r && isPlain(cv) ? fixArgs(r.model, cv) : cv;
        }
        next[k] = { ...v, select: counted };
      } else next[k] = v;
    }
    out[key] = next;
  }
  return out;
}

interface Middleware {
  $use(fn: (params: { model?: string; action: string; args: Data }, next: (p: unknown) => Promise<unknown>) => Promise<unknown>): void;
}

/** Install the null-filling on a client (every PrismaClient made from @zapx/db has it). */
export function installMongoCompat(client: unknown) {
  (client as Middleware).$use(async (params, next) => {
    const model = params.model;
    if (model && params.args) {
      params.args = fixArgs(model, params.args) as Data;
      const a = params.args;
      switch (params.action) {
        case 'create':
        case 'createMany':
        case 'createManyAndReturn':
          params.args = { ...a, data: withNulls(model, a.data) };
          break;
        case 'upsert':
          params.args = { ...a, create: withNulls(model, a.create), update: withUpdateNulls(model, a.update as Data) };
          break;
        case 'update':
        case 'updateMany':
          params.args = { ...a, data: withUpdateNulls(model, a.data as Data) };
          break;
      }
    }
    return next(params);
  });
}
