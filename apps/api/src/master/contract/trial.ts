// Copied as it is from SampConsole (packages/contract/src). Change it there first.
import { z } from 'zod';
import { personSchema } from './identity';
import { registrationAnswersSchema } from './registration';

/** Free trials: what a trial includes, and starting one for a visitor of a website. See docs/trial-contract.md. */

const key = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,99}$/);
const label = z.string().trim().min(1).max(160);

/** In the manifest. Left out by an application that cannot start a trial for the Master Console. */
export const trialOfferSchema = z.object({
  /** A read scope of the area "subscriptions". */
  readScope: z.string().max(64),
  /** A write scope of the area "subscriptions". */
  writeScope: z.string().max(64),
  /** A write scope of the area "clients". */
  startScope: z.string().max(64),
});

export const trialStatusSchema = z.object({
  /** Changes whenever the trial offer changes. Sent back with a save, so a newer edit is never overwritten. */
  version: z.string().min(1).max(200),
  /** Why no trial can be started now, such as missing email setup, or null. */
  blocked: z.string().max(300).nullable(),
  /** Who a change reaches: only trials that start later, or the running ones as well. */
  appliesTo: z.enum(['new', 'all']),
  /** Null for a free account without an end, as a marketplace has: no plan, no limits, and no length to set. */
  days: z.number().int().min(1).max(365).nullable(),
  /** The plan a trial runs on, or null when the application has no such choice. */
  plan: z.string().max(200).nullable(),
  plans: z
    .array(
      z.object({
        value: z.string().min(1).max(200),
        label,
        /** What this plan sets by itself, by key, for features and limits marked fixed. So another plan can be looked at before it is saved. */
        features: z.record(key, z.boolean()).optional(),
        limits: z.record(key, z.number().nullable()).optional(),
      }),
    )
    .max(100)
    .default([]),
  features: z
    .array(
      z.object({
        key,
        label,
        group: z.string().max(80).nullable().default(null),
        included: z.boolean(),
        /** True when it cannot be switched from here, for example because the plan decides it. */
        fixed: z.boolean().default(false),
      }),
    )
    .max(400),
  /** A value of null means "no limit". */
  limits: z
    .array(
      z.object({
        key,
        label,
        value: z.number().nullable(),
        min: z.number().default(0),
        max: z.number().nullable().default(null),
        fixed: z.boolean().default(false),
      }),
    )
    .max(60)
    .default([]),
});
export type TrialStatus = z.infer<typeof trialStatusSchema>;

export const trialSettingsSchema = z.object({
  days: z.number().int('Enter whole days').min(1, 'Enter at least 1 day').max(365, 'Enter 365 days at most').nullable(),
  plan: z.string().min(1).max(200).nullable(),
  /** Only the ones that change. Ones left out stay as they are. */
  features: z.record(key, z.boolean()),
  limits: z.record(key, z.number().nullable()),
});
export type TrialSettings = z.infer<typeof trialSettingsSchema>;

export const trialSaveSchema = z.object({ baseVersion: z.string().min(1).max(200), settings: trialSettingsSchema });
export const trialSaveResultSchema = z.object({
  outcome: z.enum(['applied', 'refused', 'conflict']),
  message: z.string().max(1000).optional(),
  /** Messages for single inputs: days, plan, or the key of a feature or limit. */
  fields: z.record(z.string().max(100), z.string().max(300)).optional(),
  status: trialStatusSchema,
});
export type TrialSaveResult = z.infer<typeof trialSaveResultSchema>;

export const trialStartSchema = z.object({
  /** The same id never starts a second trial: once started, it always gets the first answer. */
  id: z.string().min(8).max(150),
  company: z.string().trim().min(2).max(120),
  name: z.string().trim().min(1).max(120),
  /** The person has shown that this address is theirs. */
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  phone: z.string().trim().max(40).nullable(),
  /** Two letters, such as IN. */
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullable(),
  /** The website the person came from, for the application's own record. */
  source: z.string().max(120),
  /** Everything the person answered in the common registration form, by field key. See docs/registration-contract.md. */
  answers: registrationAnswersSchema.default({}),
  /** The person's Sampledge account, which the first administrator is linked to. See docs/identity-contract.md. */
  identity: personSchema.optional(),
});
export type TrialStart = z.infer<typeof trialStartSchema>;

export const trialStartResultSchema = z.discriminatedUnion('outcome', [
  z.object({
    outcome: z.literal('started'),
    client: z.object({ id: z.string().min(1).max(200), name: z.string().max(300) }),
    endsAt: z.iso.datetime().nullable(),
  }),
  /** An account with this email exists. Nothing was created or changed. */
  z.object({ outcome: z.literal('exists'), message: z.string().max(500).optional() }),
  z.object({ outcome: z.literal('refused'), message: z.string().min(1).max(500) }),
]);
export type TrialStartResult = z.infer<typeof trialStartResultSchema>;
