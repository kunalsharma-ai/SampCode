// Copied as it is from SampConsole (packages/contract/src). Change it there first.
import { z } from 'zod';

/** Opening an application's own console without a second sign-in. See "One sign-in" in docs/integration-contract.md. */

/** In the manifest. Left out by an application without it: the Master Console then shows no button to its console. */
export const launchOfferSchema = z.object({
  /** A write scope of the area "admins". */
  scope: z.string().max(64),
});

export const launchRequestSchema = z.object({
  /** The id of the person's own account in the application, as in its list "admins". A Master Owner linked the two. */
  admin: z.string().min(1).max(200),
});

export const launchResultSchema = z.discriminatedUnion('outcome', [
  /** An address of the application's own console with a code that works once, within a minute. The code stands after "#", so no server log keeps it. */
  z.object({ outcome: z.literal('ready'), url: z.url().max(2000) }),
  /** For example: the account is disabled. */
  z.object({ outcome: z.literal('refused'), message: z.string().min(1).max(500) }),
]);
export type LaunchResult = z.infer<typeof launchResultSchema>;
