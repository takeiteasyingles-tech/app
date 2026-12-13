import { z } from 'zod';
import { Email, Timestamp } from './common';
import { endpoint } from './http';

// PROD (spec 05 "Own SMTP server"): Configurações → E-mail (tie-admin, permission settings.manage). The
// mail server both Workers send through (founder invitations, password reset). The password is sealed in
// app_settings and write-only: responses only say whether there is one.

/**
 * The submission ports offered, and how each one is encrypted: TLS from the first byte, or STARTTLS
 * (required: the client never signs in without encryption). Workers cannot open port 25.
 */
export const SMTP_PORTS = { 465: 'tls', 587: 'starttls', 2465: 'tls', 2525: 'starttls', 2587: 'starttls' } as const;
export type SmtpPort = keyof typeof SMTP_PORTS;
export type SmtpSecurity = (typeof SMTP_PORTS)[SmtpPort];

/** No control characters: these values end up in SMTP commands and e-mail headers. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: refusing them is the point.
const NO_CONTROL = /^[^\u0000-\u001f\u007f\u2028\u2029]*$/;

export const SmtpConfig = z.strictObject({
  /** false = keep the settings but send as before (Resend, or the manual link). */
  enabled: z.boolean(),
  host: z
    .string()
    .trim()
    .toLowerCase()
    .max(253)
    .regex(
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/,
      'Servidor inválido. Use só o endereço, por exemplo smtp.seudominio.com.br.',
    ),
  port: z.union([z.literal(465), z.literal(587), z.literal(2465), z.literal(2525), z.literal(2587)]),
  user: z.string().trim().min(1, 'Informe o usuário.').max(254).regex(NO_CONTROL, 'Usuário inválido.'),
  fromName: z.string().trim().min(1, 'Informe o nome do remetente.').max(80).regex(NO_CONTROL, 'Nome inválido.'),
  fromEmail: Email,
});
export type SmtpConfig = z.infer<typeof SmtpConfig>;

export const MailSettings = z.object({
  smtp: SmtpConfig.nullable(),
  passwordSet: z.boolean(),
  /** tie-admin has a RESEND_API_KEY: what sends while the own server is off. */
  resend: z.boolean(),
  /** tie-admin has Cloudflare Email Sending: what sends while the own server is off or unreachable. */
  cloudflare: z.boolean().optional(),
  updatedAt: Timestamp.nullable(),
  updatedBy: z.string().nullable(),
});
export type MailSettings = z.infer<typeof MailSettings>;

export const MailSettingsBody = SmtpConfig.extend({
  /** Absent keeps the stored one; required the first time and whenever the server or the user changes. */
  password: z.string().min(1).max(256).regex(NO_CONTROL, 'Senha inválida.').optional(),
});
export type MailSettingsBody = z.infer<typeof MailSettingsBody>;

export const MailTestBody = z.strictObject({ to: Email });
export const MailTestRes = z.object({
  ok: z.boolean(),
  /** Why it did not work (pt-BR), when it did not. */
  error: z.string().nullable(),
  /** pt-BR, with ok: the own server failed before taking the message, so Cloudflare sent the test. */
  note: z.string().nullable().optional(),
});

export const adminMailApi = {
  get: endpoint({
    method: 'GET',
    path: '/admin-api/mail',
    access: 'staff',
    perm: 'settings.manage',
    res: MailSettings,
  }),
  put: endpoint({
    method: 'PUT',
    path: '/admin-api/mail',
    access: 'staff',
    perm: 'settings.manage',
    body: MailSettingsBody,
    res: MailSettings,
  }),
  /** Forgets the server and its password. */
  remove: endpoint({
    method: 'DELETE',
    path: '/admin-api/mail',
    access: 'staff',
    perm: 'settings.manage',
    res: MailSettings,
  }),
  /** Sends a fixed test message through the saved server, even while it is off. */
  test: endpoint({
    method: 'POST',
    path: '/admin-api/mail/test',
    access: 'staff',
    perm: 'settings.manage',
    body: MailTestBody,
    res: MailTestRes,
    rateLimit: 'RL_AI',
  }),
} as const;
