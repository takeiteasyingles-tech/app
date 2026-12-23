import { ApiError, foundersApi, randomToken } from '@tie/shared';
import { type AppEnv, all, batchRun, hashToken, one, q } from '@tie/worker-core';
import { Hono } from 'hono';
import { sendMail } from '../../../../app/worker/src/mail/resend';
import { auditStmt, bodyOf, paramsOf, queryOf, route } from '../lib/http';
import { studentOrigin } from '../lib/origin';

const routes = new Hono<AppEnv>();
const api = foundersApi;

interface Row {
  id: string;
  email: string;
  full_name: string;
  name: string;
  birth: string;
  created_at: number;
  invited_at: number | null;
  mail_sent_at: number | null;
  registered_at: number | null;
  invite_expires_at: number | null;
  guardian_name: string | null;
  guardian_email: string | null;
}

route(routes, api.list, async (c) => {
  const { cursor } = queryOf(c, api.list.query);
  const start = cursor
    ? await one<{ created_at: number; id: string }>(
        c.env.DB,
        'SELECT created_at, id FROM founder_waitlist WHERE id = ?',
        cursor,
      )
    : null;
  if (cursor && !start) throw new ApiError('bad_request', 'Cursor inválido.');
  const rows = await all<Row>(
    c.env.DB,
    `SELECT id, email, full_name, name, birth, created_at,
    invited_at, mail_sent_at, registered_at, invite_expires_at, guardian_name, guardian_email FROM founder_waitlist
    WHERE (? IS NULL OR created_at > ? OR (created_at = ? AND id > ?))
    ORDER BY created_at ASC, id ASC LIMIT 101`,
    start?.id ?? null,
    start?.created_at ?? null,
    start?.created_at ?? null,
    start?.id ?? null,
  );
  const page = rows.slice(0, 100);
  return c.json({
    items: page.map((r) => ({
      id: r.id,
      email: r.email,
      fullName: r.full_name,
      name: r.name,
      birth: r.birth,
      createdAt: r.created_at,
      invitedAt: r.invited_at,
      mailSentAt: r.mail_sent_at,
      registeredAt: r.registered_at,
      inviteExpiresAt: r.invite_expires_at,
      guardianName: r.guardian_name,
      guardianEmail: r.guardian_email,
    })),
    nextCursor: rows.length > 100 ? (page[99]?.id ?? null) : null,
  });
});

route(routes, api.invite, async (c) => {
  const { id } = paramsOf(c, api.invite.params);
  await bodyOf(c, api.invite.body);
  const row = await one<Row>(c.env.DB, 'SELECT * FROM founder_waitlist WHERE id = ?', id);
  if (!row) throw new ApiError('not_found');
  if (row.registered_at) throw new ApiError('conflict', 'Este fundador já criou a conta.');
  const existing = await one<{ id: string }>(c.env.DB, 'SELECT id FROM users WHERE email = ?', row.email);
  if (existing) throw new ApiError('conflict', 'Este e-mail já tem uma conta na plataforma.');
  const now = Date.now();
  const expiresAt = now + 7 * 86400_000;
  const token = randomToken(32);
  const url = `${await studentOrigin(c)}/app#/cadastro/1?convite=${encodeURIComponent(token)}`;
  await batchRun(c.env.DB, [
    q(
      c.env.DB,
      `UPDATE founder_waitlist SET invite_hash = ?, invite_expires_at = ?, invited_at = ?, mail_sent_at = NULL
      WHERE id = ? AND registered_at IS NULL`,
      await hashToken(token),
      expiresAt,
      now,
      id,
    ),
    await auditStmt(
      c,
      { action: 'founders.invite', targetType: 'founder', targetId: id, diff: { expiresAt, email: row.email } },
      now,
    ),
  ]);
  const mail = await sendMail(
    { ...c.env, APP_ORIGIN: c.env.APP_ORIGIN },
    {
      to: row.email,
      subject: 'Seu convite de Aluno Fundador · Take It Easy',
      tag: 'founder_invite',
      text: `Olá, ${row.name}! Seu acesso ao Take It Easy foi liberado. Crie sua conta neste link (válido por 7 dias): ${url}`,
      html: `<p>Olá, ${row.name.replace(/[&<>"']/g, '')}!</p><p>Seu acesso ao Take It Easy foi liberado.</p><p><a href="${url}">Criar minha conta</a></p><p>Link válido por 7 dias e para este e-mail.</p>`,
      devNote: url,
    },
  );
  // A minor's guardian gets a copy of the same invitation.
  if (row.guardian_email) {
    const guardianMail = await sendMail(
      { ...c.env, APP_ORIGIN: c.env.APP_ORIGIN },
      {
        to: row.guardian_email,
        subject: 'Convite de Aluno Fundador · Take It Easy',
        tag: 'founder_invite_guardian',
        text: `Olá! ${row.name} entrou na lista de Alunos Fundadores do Take It Easy com a sua autorização, e o acesso foi liberado. A conta é criada neste link (válido por 7 dias): ${url}`,
        html: `<p>Olá!</p><p>${row.name.replace(/[&<>"']/g, '')} entrou na lista de Alunos Fundadores do Take It Easy com a sua autorização, e o acesso foi liberado.</p><p><a href="${url}">Criar a conta</a></p><p>Link válido por 7 dias, para o e-mail ${row.email.replace(/[&<>"']/g, '')}.</p>`,
        devNote: url,
      },
    );
    if (!guardianMail.sent) console.warn('Founder guardian mail not sent', guardianMail.reason);
  }
  if (mail.sent) {
    try {
      await q(
        c.env.DB,
        'UPDATE founder_waitlist SET mail_sent_at = ? WHERE id = ? AND invite_hash = ?',
        Date.now(),
        id,
        await hashToken(token),
      ).stmt.run();
    } catch (err) {
      console.error('Founder mail status could not be recorded', err);
    }
  }
  if (mail.sent) return c.json({ sent: true, expiresAt });
  return c.json({ sent: false, expiresAt, url, ...(mail.error ? { error: mail.error } : {}) });
});

route(routes, api.remove, async (c) => {
  const { id } = paramsOf(c, api.remove.params);
  const row = await one<Row>(c.env.DB, 'SELECT * FROM founder_waitlist WHERE id = ?', id);
  if (!row) throw new ApiError('not_found');
  if (row.registered_at) {
    throw new ApiError('conflict', 'Este fundador já criou a conta. Para excluir a conta, use Usuários.');
  }
  // The row holds the invitation too, so a link already sent stops working.
  await batchRun(c.env.DB, [
    q(c.env.DB, 'DELETE FROM founder_waitlist WHERE id = ? AND registered_at IS NULL', id),
    await auditStmt(
      c,
      {
        action: 'founders.delete',
        targetType: 'founder',
        targetId: id,
        diff: { email: row.email, createdAt: row.created_at, invitedAt: row.invited_at },
      },
      Date.now(),
    ),
  ]);
  return c.json({ ok: true });
});

export default routes;
