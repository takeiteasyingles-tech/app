import { ApiError, appApi, type FounderApplyStatus, newId } from '@tie/shared';
import { type AppEnv, authRateKey, checkRateLimit, localDate, one, q, verifyTurnstile, vJson } from '@tie/worker-core';
import { type Context, Hono } from 'hono';
import {
  afterResponse,
  ageOn,
  appSettingQuery,
  auditAs,
  checkBirth,
  TERMS_SETTING,
  termsVersionOf,
} from '../account/common';
import { founderHasAccountEmail, founderWelcomeEmail } from '../mail/founderWelcomeEmail';
import { sendMail } from '../mail/resend';

const routes = new Hono<AppEnv>();
const api = appApi.founders;
const NOTICE_EVERY_MS = 24 * 3600_000;

/**
 * Tells the owner of an existing account that they need no place on the list. Anyone can type the
 * address, so it goes out at most once a day per account (the audit entry is the record) and only to
 * active accounts. An address that is just already on the list gets nothing.
 */
async function noticeExistingAccount(c: Context<AppEnv>, email: string, now: number): Promise<void> {
  const user = await one<{ id: string; email: string; name: string | null }>(
    c.env.DB,
    `SELECT u.id, u.email, p.name FROM users u LEFT JOIN profiles p ON p.user_id = u.id
     WHERE u.email = ? AND u.status = 'active' AND NOT EXISTS (
       SELECT 1 FROM audit_log WHERE target_type = 'user' AND target_id = u.id
         AND action = 'founders.has_account' AND at > ?)`,
    email,
    now - NOTICE_EVERY_MS,
  );
  if (!user) return;
  const entry = { action: 'founders.has_account', targetType: 'user', targetId: user.id };
  await (await auditAs(c, null, entry, now)).stmt.run();
  const mail = founderHasAccountEmail({ name: user.name ?? '', origin: c.env.APP_ORIGIN });
  await sendMail(c.env, { to: user.email, ...mail, tag: 'founder_has_account' });
}

routes.post(api.apply.path, vJson(api.apply.body), async (c) => {
  const body = c.req.valid('json');
  await checkRateLimit(c.env, 'RL_AUTH', authRateKey(c, body.email));
  const verdict = await verifyTurnstile(c.env, body.turnstileToken, {
    ip: c.req.header('CF-Connecting-IP') ?? null,
    action: 'signup',
  });
  if (!verdict.ok) throw new ApiError('turnstile_failed');
  const now = Date.now();
  const today = localDate(now, 'America/Sao_Paulo');
  checkBirth(body.birth, today);
  // Under 18: a legal guardian (other than the applicant) must be named and consent.
  const minor = (ageOn(body.birth, today) ?? 0) < 18;
  const guardian = minor ? body.guardian : undefined;
  if (minor && (!guardian || guardian.email === body.email)) {
    throw new ApiError('validation_failed', 'Informe o nome e o e-mail do responsável.', {
      issues: [{ path: 'guardian', code: 'required', message: 'Responsável obrigatório para menores de 18 anos.' }],
    });
  }
  const terms = await appSettingQuery(c.env.DB, TERMS_SETTING).stmt.first<{ value: string }>();
  if (body.termsVersion !== termsVersionOf(terms?.value)) {
    throw new ApiError('validation_failed', 'Os termos foram atualizados. Recarregue a página.');
  }
  // Idempotent: an address already on the list, or with an account, adds nothing and the answer says so.
  const saved = await q(
    c.env.DB,
    `INSERT OR IGNORE INTO founder_waitlist
    (id, email, full_name, name, birth, terms_version, terms_accepted_at, created_at,
     guardian_name, guardian_email, guardian_consent_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = ?)`,
    newId(now),
    body.email,
    body.fullName,
    body.name,
    body.birth,
    body.termsVersion,
    now,
    now,
    guardian?.name ?? null,
    guardian?.email ?? null,
    guardian ? now : null,
    body.email,
  ).stmt.run();
  // Only the request that created the row thanks the applicant, so repeats never mail twice. It goes out
  // after the answer: a mail failure cannot undo the application.
  let status: FounderApplyStatus = 'created';
  if (saved.meta.changes > 0) {
    const mail = founderWelcomeEmail({ name: body.name, origin: c.env.APP_ORIGIN });
    const sending = sendMail(c.env, { to: body.email, ...mail, tag: 'founder_welcome' });
    await afterResponse(
      c,
      sending.then(() => undefined),
      'founder welcome mail failed',
    );
  } else {
    const account = await one(c.env.DB, 'SELECT 1 AS n FROM users WHERE email = ?', body.email);
    status = account ? 'has_account' : 'already_listed';
    await afterResponse(c, noticeExistingAccount(c, body.email, now), 'founder account notice failed');
  }
  return c.json({ ok: true, status });
});

export default routes;
