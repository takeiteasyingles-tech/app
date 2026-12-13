// Configurações → E-mail (spec 05 "Own SMTP server"): the password is sealed, write-only and audited only
// as "changed"; it is asked again for another server or user; invitations go through the saved server.
import { adminApi, SETTINGS } from '@tie/shared';
import { readSmtpSettings } from '@tie/worker-core';
import { beforeEach, describe, expect, it } from 'vitest';
import { type Account, auditRows, ins, one, resetDb, staff, testEnv } from './helpers';

const M = adminApi.mail;
const PASSWORD = 'uma senha bem secreta';
// A reserved name (.invalid never resolves): a send through it fails without reaching anyone.
const BODY = {
  enabled: true,
  host: 'smtp.escola.invalid',
  port: 465,
  user: 'contato@escola.invalid',
  fromName: 'Take It Easy',
  fromEmail: 'contato@escola.invalid',
};

describe('own mail server', () => {
  let admin: Account;
  beforeEach(async () => {
    await resetDb();
    admin = await staff(['admin']);
  });
  const put = (json: Record<string, unknown>) => admin.client.json(M.put.path, { method: 'PUT', json });

  it('stores the password sealed and never shows it', async () => {
    expect((await admin.client.json(M.get.path)).body).toMatchObject({ smtp: null, passwordSet: false });
    const since = Date.now();
    const saved = await put({ ...BODY, password: PASSWORD });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body).toMatchObject({ smtp: BODY, passwordSet: true });
    expect(JSON.stringify(saved.body)).not.toContain(PASSWORD);
    const row = await one<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', SETTINGS.mailSmtpPassword);
    expect(row?.value).toMatch(/^v1\./);
    expect((await readSmtpSettings(testEnv))?.password).toBe(PASSWORD);
    const [audit] = await auditRows('mail.smtp', since);
    expect(audit?.diff).toContain('smtp.escola.invalid');
    expect(audit?.diff).toContain('"passwordChanged":true');
    expect(audit?.diff).not.toContain(PASSWORD);
    // The generic settings list leaves the sealed value out too.
    const list = await admin.client.json(adminApi.ops.settings.path);
    expect(JSON.stringify(list.body)).not.toContain(row?.value);
  });

  it('keeps the password for the same server and user, and asks for it otherwise', async () => {
    expect((await put(BODY)).status).toBe(400);
    await put({ ...BODY, password: PASSWORD });
    expect((await put({ ...BODY, port: 587, enabled: false })).body).toMatchObject({
      smtp: { port: 587, enabled: false },
      passwordSet: true,
    });
    expect((await put({ ...BODY, host: 'smtp.outro.invalid' })).status).toBe(400);
    expect((await put({ ...BODY, user: 'outro' })).status).toBe(400);
    expect((await readSmtpSettings(testEnv))?.config.host).toBe('smtp.escola.invalid');
    const gone = await admin.client.json(M.remove.path, { method: 'DELETE' });
    expect(gone.body).toMatchObject({ smtp: null, passwordSet: false });
    expect(await one('SELECT key FROM app_settings WHERE key LIKE ?', 'mail.%')).toBeNull();
  });

  it('refuses port 25, line breaks, bad hosts and unknown fields', async () => {
    for (const bad of [
      { port: 25 },
      { host: 'localhost' },
      { host: '10.0.0.1' },
      { host: 'smtp.escola.invalid\r\nx' },
      { user: 'a\r\nMAIL FROM:<x>' },
      { fromName: 'Escola\r\nBcc: x@example.com' },
      { fromEmail: 'x@example.com\r\nBcc: y@example.com' },
      { password: 'a\nb' },
      { security: 'none' },
    ]) {
      expect((await put({ ...BODY, password: PASSWORD, ...bad })).status, JSON.stringify(bad)).toBe(400);
    }
  });

  it('answers a test with the reason it failed, in Portuguese', async () => {
    const test = () => admin.client.json(M.test.path, { method: 'POST', json: { to: 'eu@example.com' } });
    expect((await test()).body).toMatchObject({ ok: false, error: expect.stringContaining('Salve o servidor') });
    await put({ ...BODY, password: PASSWORD, enabled: false });
    const res = await test();
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(false);
    expect(res.body.error).toContain('servidor');
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
  });

  it('sends invitations through it, with the manual link and the reason when it fails', async () => {
    await put({ ...BODY, password: PASSWORD });
    await ins('founder_waitlist', {
      id: 'founder-1',
      email: 'ana@example.com',
      full_name: 'Ana Souza',
      name: 'Ana',
      birth: '1990-05-20',
      terms_version: '2026-10',
      terms_accepted_at: 100,
      created_at: 100,
    });
    const invite = await admin.client.json('/admin-api/founders/founder-1/invite', { json: {} });
    expect(invite.status).toBe(200);
    expect(invite.body).toMatchObject({ sent: false, error: expect.stringContaining('servidor') });
    expect(invite.body.url).toContain('/app#/cadastro/1?convite=');
  });
});
