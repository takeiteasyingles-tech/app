// PROD (spec 05 "Own SMTP server"): the mail server saved in Configurações → E-mail. The settings are JSON
// in app_settings['mail.smtp']; the password is sealed apart, in 'mail.smtp.password' (secrets.ts).
import { SETTINGS, SMTP_PORTS, SmtpConfig } from '@tie/shared';
import { all } from '../db';
import type { Env } from '../env';
import { openSecret } from '../secrets';
import type { SmtpServer } from './smtp';

export interface SmtpSettings {
  config: SmtpConfig;
  /** Null when there is none, or when it was sealed under another MEDIA_TOKEN_KEY. */
  password: string | null;
  updatedAt: number;
  updatedBy: string | null;
}

/** The saved server, on or off; null when there is none. */
export async function readSmtpSettings(env: Pick<Env, 'DB' | 'MEDIA_TOKEN_KEY'>): Promise<SmtpSettings | null> {
  const rows = await all<{ key: string; value: string; at: number; by: string | null }>(
    env.DB,
    'SELECT key, value, updated_at AS at, updated_by AS by FROM app_settings WHERE key IN (?, ?)',
    SETTINGS.mailSmtp,
    SETTINGS.mailSmtpPassword,
  );
  const row = rows.find((r) => r.key === SETTINGS.mailSmtp);
  if (!row) return null;
  const config = SmtpConfig.safeParse(safeJson(row.value));
  if (!config.success) return null;
  const sealed = rows.find((r) => r.key === SETTINGS.mailSmtpPassword)?.value;
  return {
    config: config.data,
    password: await openSecret(env.MEDIA_TOKEN_KEY, SETTINGS.mailSmtpPassword, sealed),
    updatedAt: row.at,
    updatedBy: row.by,
  };
}

/** What the SMTP client connects with. */
export const smtpServerOf = (config: SmtpConfig, password: string): SmtpServer => ({
  host: config.host,
  port: config.port,
  security: SMTP_PORTS[config.port],
  user: config.user,
  password,
  fromName: config.fromName,
  fromEmail: config.fromEmail,
});

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
