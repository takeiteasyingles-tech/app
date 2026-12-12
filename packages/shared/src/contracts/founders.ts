import { z } from 'zod';
import { FullName, ShortName } from './auth';
import { Email, IsoDate, Ok } from './common';
import { endpoint } from './http';

export const FounderApplyBody = z.object({
  email: Email,
  fullName: FullName,
  name: ShortName,
  birth: IsoDate,
  termsVersion: z.string().min(1).max(40),
  acceptTerms: z.literal(true),
  turnstileToken: z.string().max(4096).default(''),
});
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
});
export type FounderRow = z.infer<typeof FounderRow>;

export const foundersApi = {
  apply: endpoint({
    method: 'POST',
    path: '/api/founders',
    access: 'public',
    body: FounderApplyBody,
    res: Ok,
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
  invite: endpoint({
    method: 'POST',
    path: '/admin-api/founders/:id/invite',
    access: 'staff',
    perm: 'users.reset_link',
    params: z.object({ id: z.string().min(1) }),
    body: z.strictObject({}),
    res: z.object({ sent: z.boolean(), expiresAt: z.number(), url: z.string().optional() }),
  }),
} as const;
