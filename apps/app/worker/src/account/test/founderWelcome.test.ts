/// <reference types="@cloudflare/vitest-plugin/types" />
// The founder form's thank-you e-mail (spec 05 "Founder welcome e-mail"): POST /api/founders.
import { appApi } from '@tie/shared';
import type { Env } from '@tie/worker-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { founderWelcomeEmail } from '../../mail/founderWelcomeEmail';
import { RESEND_ENDPOINT } from '../../mail/resend';
import { all, Client, exec, one, resetDb, signup, testEnv } from './helpers';

const PATH = appApi.founders.apply.path;
const env = { ...testEnv, RESEND_API_KEY: 're_test' } as Env;
const application = (extra: Record<string, unknown> = {}) => ({
  email: 'bia@example.com',
  fullName: 'Beatriz Lima',
  name: 'Bia',
  birth: '1990-05-20',
  termsVersion: '2026-10',
  acceptTerms: true,
  turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
  ...extra,
});
const apply = (extra: Record<string, unknown> = {}) => new Client(env).json(PATH, { json: application(extra) });

interface Sent {
  to: string[];
  subject: string;
  html: string;
  text: string;
}

/** Answers the mail API with `reply` and collects what was sent; every other request goes through. */
function mailbox(reply: () => Promise<Response> = async () => Response.json({ id: 'm1' })): Sent[] {
  const sent: Sent[] = [];
  const real = globalThis.fetch;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== RESEND_ENDPOINT) return real(input, init);
    sent.push(JSON.parse(String(init?.body)) as Sent);
    return reply();
  });
  return sent;
}

beforeEach(resetDb);
afterEach(() => {
  vi.restoreAllMocks();
});

describe('founder welcome e-mail', () => {
  it('thanks a new applicant with one HTML + plain text message', async () => {
    const sent = mailbox();
    expect(await apply()).toMatchObject({ status: 200, body: { ok: true, status: 'created' } });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: ['bia@example.com'],
      subject: 'Sua vaga de Aluno Fundador está guardada',
    });
    for (const body of [sent[0]?.html, sent[0]?.text]) {
      expect(body).toContain('Oi, Bia.');
      expect(body).not.toContain('{{');
    }
    expect(sent[0]?.html).toContain('src="http://localhost/email/tie-logo-email.png"');
  });

  it('says so, and sends nothing, when the same e-mail applies again', async () => {
    const sent = mailbox();
    await apply();
    const again = await apply({ email: 'BIA@example.com', name: 'Outra' });
    expect(again).toMatchObject({ status: 200, body: { ok: true, status: 'already_listed' } });
    expect(sent).toHaveLength(1);
    // Someone still waiting for an invitation is never pointed at the app's login.
    expect(`${sent[0]?.html}${sent[0]?.text}`).not.toMatch(/\/app\b|entrar\b/i);
  });

  it('answers that the account exists and mails its owner once a day', async () => {
    const { id } = await signup('conta@example.com');
    // The signup fixture leaves its waitlist row behind; without it only the account blocks the insert.
    await testEnv.DB.prepare('DELETE FROM founder_waitlist').run();
    const sent = mailbox();
    for (let i = 0; i < 2; i++) {
      const res = await apply({ email: 'conta@example.com', name: 'Golpe' });
      expect(res).toMatchObject({ status: 200, body: { ok: true, status: 'has_account' } });
    }
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: ['conta@example.com'], subject: 'Você já tem uma conta no Take It Easy' });
    for (const body of [sent[0]?.html, sent[0]?.text]) {
      expect(body).toContain('Oi, Ana.');
      expect(body).toContain('http://localhost/app#/entrar');
      expect(body).not.toContain('Golpe');
    }
    expect(await all('SELECT id FROM founder_waitlist')).toHaveLength(0);
    const audits = "SELECT id FROM audit_log WHERE action = 'founders.has_account' AND target_id = ?";
    expect(await all(audits, id)).toHaveLength(1);
  });

  it('sends nothing to a suspended account', async () => {
    const { id } = await signup('suspensa@example.com');
    await exec("UPDATE users SET status = 'suspended' WHERE id = ?", id);
    const sent = mailbox();
    expect((await apply({ email: 'suspensa@example.com' })).status).toBe(200);
    expect(sent).toHaveLength(0);
  });

  it.each([
    ['refuses', async () => new Response('down', { status: 500 })],
    ['is unreachable', () => Promise.reject(new Error('offline'))],
  ] as [string, () => Promise<Response>][])('keeps the application when the mail service %s', async (_, reply) => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const sent = mailbox(reply);
    expect(await apply()).toMatchObject({ status: 200, body: { ok: true } });
    expect(sent).toHaveLength(1);
    expect(errors).toHaveBeenCalled();
    expect(await one('SELECT name FROM founder_waitlist WHERE email = ?', 'bia@example.com')).toEqual({ name: 'Bia' });
  });

  it('escapes the name in the HTML and leaves it as typed in the plain text', async () => {
    const sent = mailbox();
    await apply({ name: '<b>"Bia"</b>' });
    expect(sent[0]?.html).toContain('Oi, &lt;b&gt;&quot;Bia&quot;&lt;/b&gt;.');
    expect(sent[0]?.html).not.toContain('<b>');
    expect(sent[0]?.text).toContain('Oi, <b>"Bia"</b>.');
  });

  it('builds the logo address from an origin with a trailing slash', () => {
    const { html } = founderWelcomeEmail({ name: 'Bia', origin: 'https://x.example/' });
    expect(html).toContain('src="https://x.example/email/tie-logo-email.png"');
  });
});
