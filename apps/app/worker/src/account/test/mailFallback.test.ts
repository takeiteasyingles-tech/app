/// <reference types="@cloudflare/vitest-plugin/types" />
// sendMail routes (worker/src/mail/resend.ts): own SMTP server, then Cloudflare Email Sending, then Resend.
import { SETTINGS } from '@tie/shared';
import { sealSecret } from '@tie/worker-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type MailEnv, parseMailFrom, sendMail } from '../../mail/resend';
import { exec, resetDb, testEnv } from './helpers';

const PROD = 'https://takeiteasyingles.com.br';
const MSG = { to: 'aluno@example.com', subject: 'Convite', html: '<p>Oi</p>', text: 'Oi', tag: 'test' };

beforeEach(resetDb);
afterEach(() => {
  vi.restoreAllMocks();
});

function binding(fail?: string) {
  return {
    send: vi.fn(async () => {
      if (fail) throw Object.assign(new Error(fail), { code: fail });
      return { messageId: 'cf-1' };
    }),
  };
}

function env(extra: Partial<MailEnv> = {}): MailEnv {
  return {
    ...(testEnv as unknown as MailEnv),
    APP_ORIGIN: PROD,
    MAIL_FROM: 'Take It Easy <invite@tie.example>',
    ...extra,
  };
}

async function saveSmtp(enabled: boolean) {
  const config = {
    enabled,
    host: 'mail.example.com',
    port: 465,
    user: 'u@tie.example',
    fromName: 'TIE',
    fromEmail: 'u@tie.example',
  };
  const sealed = await sealSecret(testEnv.MEDIA_TOKEN_KEY, SETTINGS.mailSmtpPassword, 'secret');
  await exec(
    'INSERT INTO app_settings(key, value, updated_by, updated_at) VALUES(?, ?, NULL, 1), (?, ?, NULL, 1)',
    SETTINGS.mailSmtp,
    JSON.stringify(config),
    SETTINGS.mailSmtpPassword,
    sealed,
  );
}

describe('parseMailFrom', () => {
  it('reads "Name <addr>" and a bare address', () => {
    expect(parseMailFrom('Take It Easy <invite@tie.example>')).toEqual({
      name: 'Take It Easy',
      email: 'invite@tie.example',
    });
    expect(parseMailFrom('invite@tie.example')).toEqual({ name: 'Take It Easy', email: 'invite@tie.example' });
    expect(parseMailFrom('')).toBeNull();
  });
});

describe('sendMail via Cloudflare Email Sending', () => {
  it('sends through the binding when no own server is on, and Resend is not called', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const EMAIL = binding();
    const r = await sendMail(env({ EMAIL: EMAIL as unknown as SendEmail, RESEND_API_KEY: 're_x' }), MSG);
    expect(r).toEqual({ sent: true, id: 'cf-1' });
    expect(EMAIL.send).toHaveBeenCalledWith({
      to: 'aluno@example.com',
      from: { name: 'Take It Easy', email: 'invite@tie.example' },
      subject: 'Convite',
      html: '<p>Oi</p>',
      text: 'Oi',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('falls back to the binding when the own server cannot be reached', async () => {
    await saveSmtp(true);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const EMAIL = binding();
    const r = await sendMail(env({ EMAIL: EMAIL as unknown as SendEmail }), MSG, {
      connect: () => {
        throw new Error('proxy request failed, cannot connect to the specified address');
      },
    });
    expect(r.sent).toBe(true);
    expect(EMAIL.send).toHaveBeenCalledTimes(1);
  });

  it('reports both reasons when the server and the binding fail', async () => {
    await saveSmtp(true);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await sendMail(env({ EMAIL: binding('E_SENDER_NOT_VERIFIED') as unknown as SendEmail }), MSG, {
      connect: () => {
        throw new Error('refused');
      },
    });
    expect(r.sent).toBe(false);
    expect(r.sent === false && r.error).toMatch(/Não foi possível conectar.*domínio do remetente/s);
  });

  it('never uses the binding on a local origin (dev, e2e slots)', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const EMAIL = binding();
    const r = await sendMail(env({ APP_ORIGIN: 'http://localhost:8787', EMAIL: EMAIL as unknown as SendEmail }), MSG);
    expect(r).toEqual({ sent: false, reason: 'no_key' });
    expect(EMAIL.send).not.toHaveBeenCalled();
  });
});
