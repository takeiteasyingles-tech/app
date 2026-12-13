// The SMTP client (services/smtp.ts) against a scripted server: what is sent, in which order, and that
// the password never leaves without encryption nor comes back in an error.
import { describe, expect, it } from 'vitest';
import {
  buildMime,
  type SmtpConnect,
  SmtpError,
  type SmtpServer,
  type SmtpSocket,
  sendSmtp,
  smtpErrorPt,
} from '../src';

const SERVER: SmtpServer = {
  host: 'smtp.escola.example',
  port: 465,
  security: 'tls',
  user: 'contato@escola.example',
  password: 's3nha-secreta',
  fromName: 'Take It Easy · Inglês',
  fromEmail: 'contato@escola.example',
};
const MSG = { to: 'ana@example.com', subject: 'Seu convite está aqui', html: '<p>Olá!</p>', text: 'Olá!\n.\nfim' };
const PLAIN = btoa('\u0000contato@escola.example\u0000s3nha-secreta');

interface Opts {
  features?: string[];
  /** Answer by command prefix; overrides the defaults. */
  on?: Record<string, string>;
  /** Extra text sent together with the 220 of STARTTLS. */
  inject?: string;
  silent?: boolean;
}

function fakeServer(opts: Opts = {}) {
  const seen: { tls: boolean; text: string }[] = [];
  let closed = 0;
  const make = (tls: boolean): SmtpSocket => {
    let out!: ReadableStreamDefaultController<Uint8Array>;
    const say = (t: string) => {
      // Split in two, as TCP may do.
      const b = new TextEncoder().encode(t);
      out.enqueue(b.slice(0, 5));
      out.enqueue(b.slice(5));
    };
    let inData = false;
    let pending = '';
    const readable = new ReadableStream<Uint8Array>({
      start(c) {
        out = c;
        if (!opts.silent && (tls === (SECURE.value === 'tls') || SECURE.value === 'starttls') && !upgraded)
          say('220 pronto\r\n');
      },
    });
    const handle = (line: string) => {
      seen.push({ tls, text: line });
      const custom = Object.entries(opts.on ?? {}).find(([k]) => line.startsWith(k))?.[1];
      if (custom) return say(`${custom}\r\n`);
      if (line.startsWith('EHLO')) {
        const f = opts.features ?? ['SIZE 1000', tls ? 'AUTH PLAIN LOGIN' : 'STARTTLS'];
        return say(`250-ola\r\n${f.map((x, i) => `250${i === f.length - 1 ? ' ' : '-'}${x}\r\n`).join('')}`);
      }
      if (line === 'STARTTLS') return say(`220 vai\r\n${opts.inject ?? ''}`);
      if (line === 'AUTH LOGIN') return say('334 VXNlcm5hbWU6\r\n');
      if (line === btoa(SERVER.user)) return say('334 UGFzc3dvcmQ6\r\n');
      if (line.startsWith('AUTH PLAIN') || line === btoa(SERVER.password)) return say('235 ok\r\n');
      if (line === 'DATA') {
        inData = true;
        return say('354 manda\r\n');
      }
      if (line !== 'QUIT') say('250 ok\r\n');
    };
    const writable = new WritableStream<Uint8Array>({
      write(chunk) {
        pending += new TextDecoder().decode(chunk);
        const end = inData ? '\r\n.\r\n' : '\r\n';
        let i = pending.indexOf(end);
        while (i >= 0) {
          const line = pending.slice(0, i);
          pending = pending.slice(i + end.length);
          inData = false;
          handle(line);
          i = pending.indexOf('\r\n');
        }
      },
    });
    return {
      readable,
      writable,
      opened: Promise.resolve({}),
      closed: new Promise(() => {}),
      close: async () => {
        closed++;
      },
      startTls: () => {
        upgraded = true;
        return make(true);
      },
    };
  };
  let upgraded = false;
  const SECURE = { value: 'tls' as 'tls' | 'starttls' };
  const connect: SmtpConnect = (s) => {
    SECURE.value = s.security;
    return make(s.security === 'tls');
  };
  return { connect, seen, closed: () => closed, lines: () => seen.map((s) => s.text) };
}

const failure = async (p: Promise<unknown>): Promise<SmtpError> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(SmtpError);
  return err as SmtpError;
};

describe('sendSmtp', () => {
  it('signs in over TLS and sends the message', async () => {
    const s = fakeServer();
    await sendSmtp(SERVER, MSG, { connect: s.connect });
    const lines = s.lines();
    expect(lines.slice(0, 5)).toEqual([
      'EHLO escola.example',
      `AUTH PLAIN ${PLAIN}`,
      'MAIL FROM:<contato@escola.example>',
      'RCPT TO:<ana@example.com>',
      'DATA',
    ]);
    expect(lines[5]).toContain('From: =?UTF-8?B?');
    expect(lines[5]).toContain('To: <ana@example.com>');
    expect(lines[6]).toBe('QUIT');
    expect(s.closed()).toBe(1);
  });

  it('upgrades with STARTTLS before the password and reads the features again', async () => {
    const s = fakeServer();
    await sendSmtp({ ...SERVER, port: 587, security: 'starttls' }, MSG, { connect: s.connect });
    expect(s.seen.filter((x) => !x.tls).map((x) => x.text)).toEqual(['EHLO escola.example', 'STARTTLS']);
    expect(s.seen.filter((x) => x.tls)[0]?.text).toBe('EHLO escola.example');
    expect(s.seen.find((x) => x.text.startsWith('AUTH'))?.tls).toBe(true);
  });

  it('never sends the password when the server offers no STARTTLS, or text was injected before it', async () => {
    for (const opts of [{ features: ['AUTH PLAIN'] }, { inject: '250 AUTH PLAIN\r\n' }]) {
      const s = fakeServer(opts);
      const err = await failure(sendSmtp({ ...SERVER, port: 587, security: 'starttls' }, MSG, { connect: s.connect }));
      expect(err.stage).toBe('tls');
      expect(s.lines().some((l) => l.startsWith('AUTH'))).toBe(false);
    }
  });

  it('falls back to AUTH LOGIN', async () => {
    const s = fakeServer({ features: ['AUTH LOGIN'] });
    await sendSmtp(SERVER, MSG, { connect: s.connect });
    expect(s.lines().slice(1, 4)).toEqual(['AUTH LOGIN', btoa(SERVER.user), btoa(SERVER.password)]);
  });

  it('reports the server answer by step, without the password', async () => {
    const auth = fakeServer({ on: { AUTH: `535 5.7.8 recusado: ${PLAIN} ${SERVER.password}` } });
    const err = await failure(sendSmtp(SERVER, MSG, { connect: auth.connect }));
    expect(err).toMatchObject({ stage: 'auth', code: 535 });
    const shown = `${err.message} ${smtpErrorPt(err)}`;
    expect(shown).toContain('535 5.7.8 recusado');
    expect(shown).not.toContain(PLAIN);
    expect(shown).not.toContain(SERVER.password);
    expect(auth.closed()).toBe(1);

    for (const [prefix, stage] of [
      ['MAIL', 'sender'],
      ['RCPT', 'recipient'],
      ['DATA', 'message'],
    ] as const) {
      const s = fakeServer({ on: { [prefix]: '550 nao' } });
      expect((await failure(sendSmtp(SERVER, MSG, { connect: s.connect }))).stage).toBe(stage);
    }
  });

  it('gives up on a silent or unreachable server', async () => {
    const s = fakeServer({ silent: true });
    expect((await failure(sendSmtp(SERVER, MSG, { connect: s.connect, timeoutMs: 20 }))).stage).toBe('timeout');
    expect(s.closed()).toBe(1);
    const down = await failure(
      sendSmtp(SERVER, MSG, {
        connect: () => {
          throw new Error('proxy request failed');
        },
      }),
    );
    expect(down).toMatchObject({ stage: 'connect', reply: 'proxy request failed' });
    const blocked = new SmtpError('connect', null, 'proxy request failed, cannot connect to the specified address');
    expect(smtpErrorPt(blocked)).toContain('antes do login');
    expect(smtpErrorPt(blocked)).not.toContain('Resposta do servidor');
    expect(smtpErrorPt(down)).not.toContain('bloqueou');
  });

  it('refuses addresses that carry line breaks before connecting', async () => {
    const s = fakeServer();
    const bad = 'ana@example.com>\r\nRCPT TO:<x@example.com';
    expect((await failure(sendSmtp(SERVER, { ...MSG, to: bad }, { connect: s.connect }))).stage).toBe('recipient');
    expect((await failure(sendSmtp({ ...SERVER, fromEmail: bad }, MSG, { connect: s.connect }))).stage).toBe('sender');
    expect(s.lines()).toEqual([]);
  });
});

describe('buildMime', () => {
  const decode = (b: string) => new TextDecoder().decode(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)));

  it('keeps names and subjects on their own header and encodes the bodies', () => {
    const subject = `Olá\r\nBcc: x@example.com ${'ção '.repeat(40)}`;
    const mime = buildMime({ ...SERVER, fromName: 'Escola\r\nBcc: y@example.com' }, { ...MSG, subject });
    expect(mime).not.toMatch(/^Bcc:/im);
    const head = mime.slice(0, mime.indexOf('\r\n\r\n'));
    const words = head.slice(head.indexOf('Subject:'), head.indexOf('Date:')).match(/=\?UTF-8\?B\?[^?]+\?=/g) ?? [];
    expect(words.every((w) => w.length <= 75)).toBe(true);
    expect(words.map((w) => decode(w.slice(10, -2))).join('')).toBe(subject.replace('\r\n', ' ').trim());
    expect(mime.split('\r\n').every((l) => l !== '.' && l.length <= 998)).toBe(true);
    expect(mime.split('\r\n')).toContain(btoa(String.fromCharCode(...new TextEncoder().encode(MSG.text))));
  });
});
