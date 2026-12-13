// Transactional e-mail of both Workers. PROD (spec 05 "Own SMTP server"): with a server on in the admin
// (Configurações → E-mail) every message goes through it. A failure after the server took the message
// is reported, not retried elsewhere, so nobody gets the same message twice. A failure before that
// (cannot connect, TLS, sign-in, no password: nothing was handed over) falls back to Cloudflare Email
// Sending, the `EMAIL` binding, when the Worker has it. With no own server on, the binding sends; without
// the binding, Resend's HTTP API does (spec 07, feature A). No SDK: one POST per message.
// Without RESEND_API_KEY nothing is sent: local dev and tests log the message (with its link) to the
// console; a deployed Worker logs a warning without the link, so a missing key shows in the logs
// without writing a live reset token into them.
import {
  type Env,
  isLocalOrigin,
  readSmtpSettings,
  type SmtpConnect,
  SmtpError,
  sendSmtp,
  smtpErrorPt,
  smtpServerOf,
} from '@tie/worker-core';

export const RESEND_ENDPOINT = 'https://api.resend.com/emails';
/** Used when MAIL_FROM is unset: Resend's shared test sender (delivers only to the account owner). */
export const DEFAULT_MAIL_FROM = 'Take It Easy <onboarding@resend.dev>';
const TIMEOUT_MS = 10_000;

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Short label for logs ('auth.reset'); never the address or the body. */
  tag: string;
  /** Logged instead of the body when no key is configured in local dev (e.g. the reset link). */
  devNote?: string;
}

export type MailResult =
  | { sent: true; id: string | null }
  | { sent: false; reason: string /** pt-BR, for staff. */; error?: string };

export interface MailEnv extends Pick<Env, 'DB' | 'MEDIA_TOKEN_KEY'> {
  APP_ORIGIN: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  EMAIL?: SendEmail;
}

/** SMTP failures before the server took the message: safe to send it another way. */
const NOTHING_HANDED_OVER = new Set(['smtp_connect', 'smtp_tls', 'smtp_auth', 'smtp_password']);

/** 'Name <addr@x>' or 'addr@x' → the binding's sender; null when there is no address. */
export function parseMailFrom(from: string | undefined): EmailAddress | null {
  const s = (from ?? '').trim();
  const m = /^(.*?)\s*<\s*([^<>\s]+@[^<>\s]+)\s*>$/.exec(s);
  if (m) return { name: (m[1] ?? '').replace(/^"|"$/g, '').trim() || 'Take It Easy', email: m[2] as string };
  return /^[^<>\s]+@[^<>\s]+$/.test(s) ? { name: 'Take It Easy', email: s } : null;
}

/** pt-BR reason for staff, from the binding's E_* error code. */
export function cloudflareMailErrorPt(code: string | null): string {
  switch (code) {
    case 'E_SENDER_NOT_VERIFIED':
    case 'E_SENDER_DOMAIN_NOT_AVAILABLE':
      return 'O domínio do remetente não está ativo no envio de e-mail da Cloudflare.';
    case 'E_RECIPIENT_PLAN_RESTRICTED':
    case 'E_RECIPIENT_NOT_ALLOWED':
      return 'O plano da conta Cloudflare só envia para endereços verificados. Para enviar a qualquer aluno, a conta precisa do plano pago de Workers (Workers Paid).';
    case 'E_RECIPIENT_SUPPRESSED':
      return 'Este endereço já devolveu e-mails ou marcou como spam; a Cloudflare não envia mais para ele.';
    case 'E_RATE_LIMIT_EXCEEDED':
    case 'E_DAILY_LIMIT_EXCEEDED':
      return 'O limite de envios da Cloudflare foi atingido. Tente mais tarde.';
    case 'E_VALIDATION_ERROR':
    case 'E_FIELD_MISSING':
      return 'A Cloudflare recusou o e-mail: confira o endereço do destinatário.';
    default:
      return `O envio de e-mail da Cloudflare falhou${code ? ` (${code})` : ''}. Tente de novo em alguns minutos.`;
  }
}

/** Sends through Cloudflare Email Sending; null when the Worker has no binding (local dev, tests). */
async function viaCloudflare(env: MailEnv, msg: MailMessage): Promise<MailResult | null> {
  if (!env.EMAIL || isLocalOrigin(env.APP_ORIGIN)) return null;
  const from = parseMailFrom(env.MAIL_FROM);
  if (!from) {
    console.error(JSON.stringify({ level: 'error', msg: 'mail send failed: MAIL_FROM has no address', tag: msg.tag }));
    return { sent: false, reason: 'cf_from', error: 'Falta o remetente (MAIL_FROM) do envio pela Cloudflare.' };
  }
  try {
    const r = await env.EMAIL.send({ to: msg.to, from, subject: msg.subject, html: msg.html, text: msg.text });
    return { sent: true, id: r?.messageId ?? null };
  } catch (err) {
    const raw = (err as { code?: unknown } | null)?.code;
    const code = typeof raw === 'string' ? raw : null;
    console.error(JSON.stringify({ level: 'error', msg: 'mail send failed', tag: msg.tag, via: 'cloudflare', code }));
    return { sent: false, reason: `cf_${code ?? 'error'}`, error: cloudflareMailErrorPt(code) };
  }
}

export interface MailOptions {
  /** Override for tests. */
  fetcher?: typeof fetch;
  connect?: SmtpConnect;
  /** The admin's test, after the own server already failed: go straight to Cloudflare / Resend. */
  skipSmtp?: boolean;
}

/** Sends through the own server; null when there is none on (then Resend sends). */
async function viaSmtp(env: MailEnv, msg: MailMessage, connect?: SmtpConnect): Promise<MailResult | null> {
  const smtp = await readSmtpSettings(env);
  if (!smtp?.config.enabled) return null;
  if (!smtp.password) {
    console.error(JSON.stringify({ level: 'error', msg: 'mail send failed: no SMTP password', tag: msg.tag }));
    return { sent: false, reason: 'smtp_password', error: 'Digite de novo a senha em Configurações → Notificações.' };
  }
  try {
    await sendSmtp(smtpServerOf(smtp.config, smtp.password), msg, { connect });
    return { sent: true, id: null };
  } catch (err) {
    const { stage, code } = err instanceof SmtpError ? err : { stage: 'unknown', code: null };
    console.error(JSON.stringify({ level: 'error', msg: 'mail send failed', tag: msg.tag, smtp: stage, code }));
    return { sent: false, reason: `smtp_${stage}`, error: smtpErrorPt(err) };
  }
}

/** Sends one message. Never throws: a failure is logged and returned, so callers can ignore it. */
export async function sendMail(env: MailEnv, msg: MailMessage, opts: MailOptions = {}): Promise<MailResult> {
  let own: MailResult | null = null;
  try {
    if (!opts.skipSmtp) own = await viaSmtp(env, msg, opts.connect);
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', msg: 'smtp settings not read', tag: msg.tag, error: String(err) }));
    own = { sent: false, reason: 'smtp_settings' };
  }
  if (own && (own.sent || !NOTHING_HANDED_OVER.has(own.reason))) return own;
  const cf = await viaCloudflare(env, msg);
  if (own) {
    // The own server never took the message: Cloudflare sends it, or both reasons are reported.
    if (!cf) return own;
    if (cf.sent) {
      console.warn(
        JSON.stringify({
          level: 'warn',
          msg: 'own mail server failed, sent via cloudflare',
          tag: msg.tag,
          smtp: own.reason,
        }),
      );
      return cf;
    }
    return { sent: false, reason: cf.reason, error: `${own.error ?? ''} ${cf.error ?? ''}`.trim() };
  }
  if (cf) return cf;
  const key = env.RESEND_API_KEY?.trim();
  if (!key) {
    if (isLocalOrigin(env.APP_ORIGIN)) {
      console.log(`[mail:${msg.tag}] RESEND_API_KEY is not set; not sent. ${msg.devNote ?? msg.subject}`);
    } else {
      console.warn(JSON.stringify({ level: 'warn', msg: 'mail not sent: RESEND_API_KEY is not set', tag: msg.tag }));
    }
    return { sent: false, reason: 'no_key' };
  }
  try {
    const res = await (opts.fetcher ?? fetch)(RESEND_ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.MAIL_FROM?.trim() || DEFAULT_MAIL_FROM,
        to: [msg.to],
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        tags: [{ name: 'kind', value: msg.tag.replace(/[^\w-]/g, '_') }],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      // Resend's error body names the problem (unverified domain, bad key); it never echoes the key.
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      console.error(
        JSON.stringify({ level: 'error', msg: 'mail send failed', tag: msg.tag, status: res.status, detail }),
      );
      return { sent: false, reason: `http_${res.status}` };
    }
    const data = (await res.json().catch(() => null)) as { id?: unknown } | null;
    return { sent: true, id: typeof data?.id === 'string' ? data.id : null };
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', msg: 'mail send failed', tag: msg.tag, error: String(err) }));
    return { sent: false, reason: 'network' };
  }
}
