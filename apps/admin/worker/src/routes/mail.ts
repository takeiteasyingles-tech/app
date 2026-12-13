// /admin-api/mail (Configurações → E-mail, permission settings.manage). PROD (spec 05 "Own SMTP server"):
// the mail server the founder invitations and the password-reset e-mails go through. The password is
// sealed in app_settings (worker-core secrets.ts) and write-only: no response, log or audit row has it.
import { adminApi, SETTINGS } from '@tie/shared';
import {
  type AppEnv,
  batchRun,
  isLocalOrigin,
  type Query,
  q,
  readSmtpSettings,
  SmtpError,
  sealSecret,
  sendSmtp,
  smtpErrorPt,
  smtpServerOf,
} from '@tie/worker-core';
import { Hono } from 'hono';
import { sendMail } from '../../../../app/worker/src/mail/resend';
import { actor, auditStmt, bodyOf, type Ctx, invalid, route } from '../lib/http';

const routes = new Hono<AppEnv>();
const api = adminApi.mail;

async function view(c: Ctx) {
  const s = await readSmtpSettings(c.env);
  return {
    smtp: s?.config ?? null,
    passwordSet: !!s?.password,
    resend: !!c.env.RESEND_API_KEY?.trim(),
    cloudflare: !!c.env.EMAIL && !isLocalOrigin(c.env.APP_ORIGIN),
    updatedAt: s?.updatedAt ?? null,
    updatedBy: s?.updatedBy ?? null,
  };
}

const put = (c: Ctx, key: string, value: string, now: number): Query<unknown> =>
  q(
    c.env.DB,
    `INSERT INTO app_settings(key, value, updated_by, updated_at) VALUES(?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    key,
    value,
    actor(c).userId,
    now,
  );

route(routes, api.get, async (c) => c.json(await view(c)));

route(routes, api.put, async (c) => {
  const { password, ...config } = await bodyOf(c, api.put.body);
  const before = await readSmtpSettings(c.env);
  if (password === undefined) {
    if (!before?.password) throw invalid('password', 'Digite a senha do servidor de e-mail.');
    // A stored password only ever goes to the server and the user it was typed for.
    if (before.config.host !== config.host || before.config.user !== config.user)
      throw invalid('password', 'Você mudou o servidor ou o usuário. Digite a senha de novo.');
  }
  const now = Date.now();
  const stmts: Query<unknown>[] = [put(c, SETTINGS.mailSmtp, JSON.stringify(config), now)];
  if (password !== undefined) {
    const sealed = await sealSecret(c.env.MEDIA_TOKEN_KEY, SETTINGS.mailSmtpPassword, password);
    stmts.push(put(c, SETTINGS.mailSmtpPassword, sealed, now));
  }
  stmts.push(
    await auditStmt(
      c,
      {
        action: 'mail.smtp',
        targetType: 'app_setting',
        targetId: SETTINGS.mailSmtp,
        diff: { from: before?.config ?? null, to: config, passwordChanged: password !== undefined },
      },
      now,
    ),
  );
  await batchRun(c.env.DB, stmts);
  return c.json(await view(c));
});

route(routes, api.remove, async (c) => {
  const before = await readSmtpSettings(c.env);
  const now = Date.now();
  await batchRun(c.env.DB, [
    q(c.env.DB, 'DELETE FROM app_settings WHERE key IN (?, ?)', SETTINGS.mailSmtp, SETTINGS.mailSmtpPassword),
    await auditStmt(
      c,
      {
        action: 'mail.smtp',
        targetType: 'app_setting',
        targetId: SETTINGS.mailSmtp,
        diff: { from: before?.config ?? null, to: null },
      },
      now,
    ),
  ]);
  return c.json(await view(c));
});

/** Same text as the real fallback: the test proves the route invitations take. */
async function testViaCloudflare(c: Ctx, to: string, why: string | null) {
  const r = await sendMail(
    c.env,
    {
      to,
      subject: 'E-mail de teste do Take It Easy',
      text: 'Funcionou! O Take It Easy já consegue enviar e-mails pelo envio da Cloudflare.',
      html: '<p>Funcionou!</p><p>O Take It Easy já consegue enviar e-mails pelo envio da Cloudflare.</p>',
      tag: 'mail.test',
    },
    { skipSmtp: true },
  );
  if (!r.sent)
    return c.json({ ok: false, error: [why, r.error].filter(Boolean).join(' ') || 'O teste não funcionou.' });
  const note = why
    ? `${why} Por isso o teste saiu pelo envio da Cloudflare, que também leva os convites e a recuperação de senha enquanto o seu servidor não responder.`
    : 'O teste saiu pelo envio da Cloudflare, que leva os convites e a recuperação de senha enquanto não houver servidor próprio ligado.';
  return c.json({ ok: true, error: null, note });
}

route(routes, api.test, async (c) => {
  const { to } = await bodyOf(c, api.test.body);
  const s = await readSmtpSettings(c.env);
  const cloudflare = !!c.env.EMAIL && !isLocalOrigin(c.env.APP_ORIGIN);
  if (!s?.password) {
    if (cloudflare) return testViaCloudflare(c, to, null);
    return c.json({ ok: false, error: 'Salve o servidor e a senha antes de testar.' });
  }
  try {
    await sendSmtp(smtpServerOf(s.config, s.password), {
      to,
      subject: 'E-mail de teste do Take It Easy',
      text: 'Funcionou! O Take It Easy já consegue enviar e-mails pelo seu servidor.',
      html: '<p>Funcionou!</p><p>O Take It Easy já consegue enviar e-mails pelo seu servidor.</p>',
    });
    return c.json({ ok: true, error: null });
  } catch (err) {
    const stage = err instanceof SmtpError ? err.stage : 'unknown';
    console.warn(JSON.stringify({ level: 'warn', msg: 'smtp test failed', stage }));
    // Nothing reached the own server: show that the fallback the invitations use works.
    if (cloudflare && (stage === 'connect' || stage === 'tls' || stage === 'auth'))
      return testViaCloudflare(c, to, smtpErrorPt(err));
    return c.json({ ok: false, error: smtpErrorPt(err) });
  }
});

export default routes;
