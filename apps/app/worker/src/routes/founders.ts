import { ApiError, appApi, newId } from '@tie/shared';
import { type AppEnv, authRateKey, checkRateLimit, localDate, q, verifyTurnstile, vJson } from '@tie/worker-core';
import { Hono } from 'hono';
import { appSettingQuery, checkBirth, TERMS_SETTING, termsVersionOf } from '../account/common';

const routes = new Hono<AppEnv>();
const api = appApi.founders;

routes.post(api.apply.path, vJson(api.apply.body), async (c) => {
  const body = c.req.valid('json');
  await checkRateLimit(c.env, 'RL_AUTH', authRateKey(c, body.email));
  const verdict = await verifyTurnstile(c.env, body.turnstileToken, {
    ip: c.req.header('CF-Connecting-IP') ?? null,
    action: 'signup',
  });
  if (!verdict.ok) throw new ApiError('turnstile_failed');
  const now = Date.now();
  checkBirth(body.birth, localDate(now, 'America/Sao_Paulo'));
  const terms = await appSettingQuery(c.env.DB, TERMS_SETTING).stmt.first<{ value: string }>();
  if (body.termsVersion !== termsVersionOf(terms?.value)) {
    throw new ApiError('validation_failed', 'Os termos foram atualizados. Recarregue a página.');
  }
  // Idempotent for the visitor, without exposing whether an e-mail is already on the list.
  await q(
    c.env.DB,
    `INSERT OR IGNORE INTO founder_waitlist
    (id, email, full_name, name, birth, terms_version, terms_accepted_at, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = ?)`,
    newId(now),
    body.email,
    body.fullName,
    body.name,
    body.birth,
    body.termsVersion,
    now,
    now,
    body.email,
  ).stmt.run();
  return c.json({ ok: true });
});

export default routes;
