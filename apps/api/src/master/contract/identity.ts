// Copied as it is from SampConsole (packages/contract/src). Change it there first.
import { z } from 'zod';

/** One Sampledge account for every application. See docs/identity-contract.md. */

const https = z
  .string()
  .trim()
  .max(500)
  .pipe(z.url({ protocol: /^https?$/ }));
/** Left out by an application that does not know Sampledge accounts yet. Needs the `oidc` part as well. */
export const identityOfferSchema = z.object({
  /** A read scope of the area "users". */
  readScope: z.string().max(64),
  /** A write scope of the area "users". */
  writeScope: z.string().max(64),
  /** Starts the sign-in at once. Takes `return` and `login_hint`. */
  startUrl: https,
  /** Where the identity server tells the application that a session has ended. */
  backchannelUrl: https,
});
export type IdentityOffer = z.infer<typeof identityOfferSchema>;

/** A person on the identity server. Never identified by the email. */
export const personSchema = z.object({ issuer: z.string().min(1).max(300), sub: z.string().min(1).max(255) });
export type Person = z.infer<typeof personSchema>;

/** `email` is null unless the identity server has confirmed it. */
export const identityFindSchema = personSchema.extend({ email: z.string().trim().toLowerCase().pipe(z.email()).nullable() });
export const identityAccountsSchema = z.object({
  accounts: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        client: z.object({ id: z.string().max(200), name: z.string().max(300) }).nullable(),
        status: z.enum(['active', 'suspended']),
        linked: z.boolean(),
      }),
    )
    .max(50),
});
export type IdentityAccount = z.infer<typeof identityAccountsSchema>['accounts'][number];

/** `at` orders the messages: one older than the last is ignored. */
export const identityStateSchema = personSchema.extend({ active: z.boolean(), at: z.iso.datetime() });
export const identityStateResultSchema = z.object({ ok: z.literal(true), accounts: z.number().int().min(0) });
export type IdentityAccounts = z.infer<typeof identityAccountsSchema>;
export type IdentityState = z.infer<typeof identityStateSchema>;
