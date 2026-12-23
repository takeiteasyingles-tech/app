import { z } from 'zod';
import { FullName, ShortName } from './auth';
import { Email, IsoDate, Ok } from './common';
import { endpoint } from './http';

/** Legal guardian of an applicant under 18 (required by the server for minors). */
export const FounderGuardian = z.object({
  name: FullName,
  email: Email,
  consent: z.literal(true),
});
export const FounderApplyBody = z.object({
  email: Email,
  fullName: FullName,
  name: ShortName,
  birth: IsoDate,
  termsVersion: z.string().min(1).max(40),
  acceptTerms: z.literal(true),
  turnstileToken: z.string().max(4096).default(''),
  guardian: FounderGuardian.optional(),
});
/** What came of an application. Only `created` put a new row on the list. */
export const FounderApplyStatus = z.enum(['created', 'already_listed', 'has_account']);
export type FounderApplyStatus = z.infer<typeof FounderApplyStatus>;
export const FounderRow = z.object({
  id: z.string(),
  email: z.string(),
  fullName: z.string(),
  name: z.string(),
  birth: z.string(),
  createdAt: z.number(),
  invitedAt: z.number().nullable(),
  mailSentAt: z.number().nullable(),
  registeredAt: z.number().nullable(),
  inviteExpiresAt: z.number().nullable(),
  guardianName: z.string().nullable().default(null),
  guardianEmail: z.string().nullable().default(null),
});
export type FounderRow = z.infer<typeof FounderRow>;

export const foundersApi = {
  apply: endpoint({
    method: 'POST',
    path: '/api/founders',
    access: 'public',
    body: FounderApplyBody,
    res: Ok.extend({ status: FounderApplyStatus }),
    rateLimit: 'RL_AUTH',
  }),
  list: endpoint({
    method: 'GET',
    path: '/admin-api/founders',
    access: 'staff',
    perm: 'users.read',
    query: z.object({ cursor: z.string().max(120).optional() }),
    res: z.object({ items: z.array(FounderRow), nextCursor: z.string().nullable() }),
  }),
  /** Takes an applicant off the list; refused (conflict) once they created their account. */
  remove: endpoint({
    method: 'DELETE',
    path: '/admin-api/founders/:id',
    access: 'staff',
    perm: 'users.delete',
    params: z.object({ id: z.string().min(1) }),
    res: Ok,
  }),
  invite: endpoint({
    method: 'POST',
    path: '/admin-api/founders/:id/invite',
    access: 'staff',
    perm: 'users.reset_link',
    params: z.object({ id: z.string().min(1) }),
    body: z.strictObject({}),
    res: z.object({
      sent: z.boolean(),
      expiresAt: z.number(),
      url: z.string().optional(),
      /** Why the own mail server did not send it (pt-BR), when there is one. */
      error: z.string().optional(),
    }),
  }),
} as const;
