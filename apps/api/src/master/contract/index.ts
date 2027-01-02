// Copied as it is from SampConsole (packages/contract/src). Change it there first.
import { z } from 'zod';
import { controlsOfferSchema } from './controls';
import { emailOfferSchema } from './email';
import { identityOfferSchema } from './identity';
import { launchOfferSchema } from './launch';
import { plansOfferSchema } from './plans';
import { trialOfferSchema } from './trial';
import { oidcOfferSchema } from './oidc';

/** What the connected applications expose under /master/v1. See docs/integration-contract.md. */
export const CONTRACT_VERSION = 1;

/** The subjects an application's scopes belong to. Each one is also a pair of master permissions (view and manage). */
export const AREAS = [
  'clients',
  'subscriptions',
  'plans',
  'features',
  'users',
  'admins',
  'tickets',
  'enquiries',
  'integrations',
  'settings',
  'audit',
  'stats',
] as const;
export type Area = (typeof AREAS)[number];

/** The lists with a shared meaning in every application. An application may add lists of its own, such as "invoices". */
export const RESOURCES = [
  'organisations',
  'users',
  'admins',
  'plans',
  'features',
  'tickets',
  'enquiries',
  'registrations',
  'audit',
] as const;
export type Resource = string;
/** Names under /master/v1 that are not lists. */
const RESERVED = [
  'manifest',
  'health',
  'stats',
  'commands',
  'controls',
  'email',
  'events',
  'identity',
  'launch',
  'oidc',
  'plan-catalogue',
  'trial',
];
export const resourceKey = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,39}$/)
  .refine((v) => !RESERVED.includes(v), 'This name is used by the contract itself');

const key = z.string().regex(/^[a-z][a-z0-9_.:-]{0,63}$/);
const text = (max: number) => z.string().trim().min(1).max(max);
export const scalar = z.union([z.string().max(4000), z.number(), z.boolean(), z.null()]);
export type Scalar = z.infer<typeof scalar>;

export const scopeSchema = z.object({
  key,
  label: text(120),
  area: z.enum(AREAS),
  access: z.enum(['read', 'write']),
});
export type Scope = z.infer<typeof scopeSchema>;

export const fieldSchema = z.object({
  key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/),
  label: text(120),
  /** multiselect: the chosen values as one text, separated by commas. */
  kind: z.enum(['text', 'textarea', 'number', 'boolean', 'select', 'multiselect', 'date']),
  required: z.boolean().default(false),
  help: z.string().max(300).optional(),
  options: z
    .array(z.object({ value: text(200), label: text(200) }))
    .max(300)
    .optional(),
  /** For a select: the choices are the records of this list (id and label), read when the form opens. */
  source: resourceKey.optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  /** The row field whose current value fills this input. */
  from: z.string().max(64).optional(),
});
export type CommandField = z.infer<typeof fieldSchema>;

export const commandSchema = z.object({
  type: key,
  label: text(120),
  description: z.string().max(400).default(''),
  scope: key,
  /** The list whose rows this command acts on, or null when it acts on the whole application. */
  target: resourceKey.nullable(),
  /** For a command without a target, such as "Create a client": the list it is shown above. */
  list: resourceKey.optional(),
  fields: z.array(fieldSchema).max(40).default([]),
  /** Shown with a stronger confirmation, for example suspending a client. */
  sensitive: z.boolean().default(false),
});
export type CommandDefinition = z.infer<typeof commandSchema>;

const columns = z
  .array(
    z.object({
      key: z.string().min(1).max(64),
      label: text(80),
      kind: z.enum(['text', 'number', 'date', 'status', 'boolean']).default('text'),
    }),
  )
  .min(1)
  .max(20);
export const resourceSchema = z.object({
  resource: resourceKey,
  label: text(80),
  /** The heading this section stands under, such as "Revenue". */
  group: text(40).optional(),
  description: z.string().max(300).optional(),
  /** A list inside a record of another list, such as the modules of a plan. It is read with ?parent=<record id> and shown on that record's page. */
  parent: resourceKey.optional(),
  /** The application answers GET /<list>/<id> with more about one record. */
  details: z.boolean().default(false),
  scope: key,
  columns,
});
export type ResourceDefinition = z.infer<typeof resourceSchema>;

export const manifestSchema = z
  .object({
    contract: z.literal(CONTRACT_VERSION),
    application: z.object({
      key,
      name: text(80),
      version: text(40),
      environment: z.enum(['production', 'staging', 'test', 'development']),
    }),
    modules: z
      .array(z.object({ key, label: text(120) }))
      .max(200)
      .default([]),
    scopes: z.array(scopeSchema).max(200),
    resources: z.array(resourceSchema).max(80),
    commands: z.array(commandSchema).max(300),
    email: emailOfferSchema.optional(),
    launch: launchOfferSchema.optional(),
    trial: trialOfferSchema.optional(),
    oidc: oidcOfferSchema.optional(),
    identity: identityOfferSchema.optional(),
    plans: plansOfferSchema.optional(),
    controls: controlsOfferSchema.optional(),
  })
  .superRefine((m, ctx) => {
    const scopes = new Map(m.scopes.map((s) => [s.key, s]));
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (scopes.size !== m.scopes.length) issue('A scope is listed twice');
    if (new Set(m.commands.map((c) => c.type)).size !== m.commands.length) issue('A command is listed twice');
    if (new Set(m.resources.map((r) => r.resource)).size !== m.resources.length) issue('A list is listed twice');
    const needs = (name: string, key: string | undefined, access: 'read' | 'write', area: string) => {
      const s = key === undefined ? null : scopes.get(key);
      if (key !== undefined && (s?.access !== access || s.area !== area))
        issue(`${name} needs a ${access} scope of the area ${area} from the manifest`);
    };
    needs('Email', m.email?.readScope, 'read', 'settings');
    needs('Email', m.email?.writeScope, 'write', 'settings');
    needs('OIDC sign-in', m.oidc?.readScope, 'read', 'settings');
    needs('OIDC sign-in', m.oidc?.writeScope, 'write', 'settings');
    needs('Switches', m.controls?.readScope, 'read', 'settings');
    needs('Switches', m.controls?.writeScope, 'write', 'settings');
    needs('Plans', m.plans?.readScope, 'read', 'plans');
    needs('Plans', m.plans?.writeScope, 'write', 'plans');
    needs('Free trials', m.trial?.readScope, 'read', 'subscriptions');
    needs('Free trials', m.trial?.writeScope, 'write', 'subscriptions');
    needs('Free trials', m.trial?.startScope, 'write', 'clients');
    needs('Sampledge accounts', m.identity?.readScope, 'read', 'users');
    needs('Sampledge accounts', m.identity?.writeScope, 'write', 'users');
    if (m.identity && !m.oidc) issue('Sampledge accounts need OIDC sign-in as well');
    const open = m.launch && scopes.get(m.launch.scope);
    if (m.launch && (open?.access !== 'write' || open.area !== 'admins'))
      issue('Launch needs a write scope of the area admins from the manifest');
    if (m.launch && !m.resources.find((r) => r.resource === 'admins' && !r.parent && r.columns.some((c) => c.key === 'email')))
      issue('Launch needs the list admins, with the column email');
    const lists = new Map(m.resources.map((r) => [r.resource, r]));
    for (const r of m.resources) {
      if (scopes.get(r.scope)?.access !== 'read') issue(`List ${r.resource} must use a read scope from the manifest`);
      if (r.parent && (!lists.get(r.parent)?.details || lists.get(r.parent)!.parent))
        issue(`List ${r.resource} must stand inside a main list that has details`);
      if (r.parent && r.details) issue(`List ${r.resource} stands inside a record and cannot have details itself`);
    }
    for (const c of m.commands) {
      if (scopes.get(c.scope)?.access !== 'write') issue(`Command ${c.type} must use a write scope from the manifest`);
      if ((c.target && !lists.has(c.target)) || (c.list && (c.target || !lists.has(c.list) || lists.get(c.list)!.parent)))
        issue(`Command ${c.type} acts on ${c.target}, which the manifest does not list`);
      for (const f of c.fields) {
        if (['select', 'multiselect'].includes(f.kind) && !f.options?.length && !f.source)
          issue(`Field ${f.key} of ${c.type} has no options`);
        if (f.source && (f.kind !== 'select' || !lists.has(f.source) || lists.get(f.source)!.parent))
          issue(`Field ${f.key} of ${c.type} must take its choices from a main list`);
      }
    }
  });
export type Manifest = z.infer<typeof manifestSchema>;

export const healthSchema = z.object({
  status: z.enum(['ok', 'degraded', 'down']),
  checks: z
    .array(z.object({ name: text(80), ok: z.boolean(), detail: z.string().max(400).optional() }))
    .max(50)
    .default([]),
});
export type Health = z.infer<typeof healthSchema>;

const count = z.number().int().nonnegative().optional();
/** A count the application cannot give is left out. It is never sent as zero. */
export const statsSchema = z.object({
  clientsTotal: count,
  clientsActive: count,
  clientsInactive: count,
  clientsSuspended: count,
  clientsTrial: count,
  clientsPendingApproval: count,
  usersTotal: count,
  /** People active in the last 30 days. */
  usersActive: count,
  subscriptionsActive: count,
  subscriptionsExpiringSoon: count,
  subscriptionsExpired: count,
  ticketsOpen: count,
  ticketsResolved: count,
  enquiriesNew: count,
  registrationsNew: count,
});
export type Stats = z.infer<typeof statsSchema>;

export const rowSchema = z.object({
  id: z.string().min(1).max(200),
  /** Changes whenever the record changes. Sent back with a command so that a newer edit is never overwritten. */
  version: z.string().min(1).max(200),
  label: z.string().max(300),
  fields: z.record(z.string().max(64), scalar),
  /** The commands that make sense for this record now. Left out: every command of the list. */
  commands: z.array(key).max(60).optional(),
});
export type Row = z.infer<typeof rowSchema>;
export const pageSchema = z.object({
  items: z.array(rowSchema).max(100),
  next: z.string().max(500).nullable(),
  total: z.number().int().nonnegative().optional(),
});
export type Page = z.infer<typeof pageSchema>;

const sectionTitle = text(120);
/** More about one record: facts, small tables and conversations, in the order to show them. */
export const detailSchema = z.object({
  row: rowSchema,
  sections: z
    .array(
      z.discriminatedUnion('kind', [
        z.object({
          kind: z.literal('facts'),
          title: sectionTitle,
          facts: z
            .array(
              z.object({ label: text(120), value: scalar, kind: z.enum(['text', 'number', 'date', 'status', 'boolean']).default('text') }),
            )
            .max(60),
        }),
        z.object({ kind: z.literal('table'), title: sectionTitle, columns, rows: z.array(z.record(z.string().max(64), scalar)).max(200) }),
        z.object({
          kind: z.literal('messages'),
          title: sectionTitle,
          messages: z
            .array(
              z.object({
                who: z.string().max(200),
                at: z.string().max(40),
                text: z.string().max(20_000),
                note: z.string().max(80).optional(),
              }),
            )
            .max(300),
        }),
      ]),
    )
    .max(20),
});
export type Detail = z.infer<typeof detailSchema>;

export const paramsSchema = z.record(z.string().max(64), scalar);
export const commandRequestSchema = z.object({
  /** Also the idempotency key: the same id always returns the first result. */
  id: z.string().min(8).max(100),
  mode: z.enum(['preview', 'execute']),
  type: key,
  targetId: z.string().min(1).max(200).nullable(),
  params: paramsSchema,
  /** The version shown in the preview. Required when mode is execute and the command has a target. */
  baseVersion: z.string().max(200).nullable(),
});
export type CommandRequest = z.infer<typeof commandRequestSchema>;

export const changeSchema = z.object({ field: z.string().max(64), label: z.string().max(120), from: scalar, to: scalar });
export type Change = z.infer<typeof changeSchema>;
export const commandResultSchema = z.object({
  outcome: z.enum(['preview', 'applied', 'refused', 'conflict']),
  message: z.string().max(1000).optional(),
  changes: z.array(changeSchema).max(200).default([]),
  warnings: z.array(z.string().max(500)).max(50).default([]),
  version: z.string().max(200).nullable().default(null),
  /** The client this change affects, for the master audit log. */
  client: z
    .object({ id: z.string().max(200), name: z.string().max(300) })
    .nullable()
    .default(null),
  targetLabel: z.string().max(300).nullable().default(null),
});
export type CommandResult = z.infer<typeof commandResultSchema>;

export * from './controls';
export * from './email';
export * from './identity';
export * from './launch';
export * from './oidc';
export * from './params';
export * from './plans';
export * from './signing';
export * from './trial';
