// PROD (spec 05 "Own SMTP server"): a small SMTP submission client over Workers TCP sockets, for the mail
// server an admin sets in Configurações → E-mail. One message per connection, always encrypted: TLS from
// the first byte, or STARTTLS, without which it gives up before sending the password. Every value that
// reaches a command or a header is checked for line breaks here too, whatever the caller validated.
import { toBase64, utf8 } from '../bytes';

export interface SmtpServer {
  host: string;
  port: number;
  security: 'tls' | 'starttls';
  user: string;
  password: string;
  fromName: string;
  fromEmail: string;
}

export interface SmtpMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** The part of a Workers Socket the client uses (tests pass a fake). */
export interface SmtpSocket {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  opened: Promise<unknown>;
  closed: Promise<unknown>;
  close(): Promise<unknown>;
  startTls(): SmtpSocket;
}
export type SmtpConnect = (server: SmtpServer) => SmtpSocket | Promise<SmtpSocket>;

export type SmtpStage = 'connect' | 'tls' | 'auth' | 'sender' | 'recipient' | 'message' | 'timeout';

/** A failed send. `reply` is the server's own answer, with the password removed. */
export class SmtpError extends Error {
  constructor(
    readonly stage: SmtpStage,
    readonly code: number | null = null,
    readonly reply: string = '',
  ) {
    super(`smtp ${stage}${code ? ` ${code}` : ''}${reply ? `: ${reply}` : ''}`);
    this.name = 'SmtpError';
  }
}

const TIMEOUT_MS = 20_000;
const MAX_REPLY = 16_384;
/** One address, ASCII only, with nothing that could end a command or a header. */
const ADDRESS = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;

const b64 = (text: string): string => toBase64(utf8(text));
/** Line breaks and other control characters become spaces. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the point.
const oneLine = (text: string): string => text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();

/** RFC 2047 encoded words of at most 75 characters, folded, never splitting a character. */
function encodeHeader(text: string): string {
  const words: string[] = [];
  let chunk = '';
  for (const ch of oneLine(text)) {
    if (utf8(chunk + ch).length > 42) {
      words.push(chunk);
      chunk = '';
    }
    chunk += ch;
  }
  words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${b64(w)}?=`).join('\r\n ');
}

const base64Lines = (text: string): string => (b64(text).match(/.{1,76}/g) ?? []).join('\r\n');

/** The message as sent after DATA, without the final dot. Bodies are base64, so no line can be a lone dot. */
export function buildMime(server: SmtpServer, msg: SmtpMessage, now = new Date(), id = crypto.randomUUID()): string {
  if (!ADDRESS.test(server.fromEmail)) throw new SmtpError('sender');
  if (!ADDRESS.test(msg.to)) throw new SmtpError('recipient');
  const boundary = `tie-${id}`;
  const part = (type: string, body: string) =>
    `--${boundary}\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${base64Lines(body)}\r\n`;
  return [
    `From: ${encodeHeader(server.fromName)} <${server.fromEmail}>`,
    `To: <${msg.to}>`,
    `Subject: ${encodeHeader(msg.subject)}`,
    `Date: ${now.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${id}@${domainOf(server.fromEmail)}>`,
    'Auto-Submitted: auto-generated',
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `${part('text/plain', msg.text)}${part('text/html', msg.html)}--${boundary}--`,
  ].join('\r\n');
}

const domainOf = (address: string): string => address.slice(address.lastIndexOf('@') + 1);

const connectSocket: SmtpConnect = async (server) => {
  // Loaded on use: the module only exists inside the Workers runtime.
  const { connect } = await import('cloudflare:sockets');
  return connect(
    { hostname: server.host, port: server.port },
    { secureTransport: server.security === 'tls' ? 'on' : 'starttls', allowHalfOpen: false },
  ) as unknown as SmtpSocket;
};

interface Reply {
  code: number;
  lines: string[];
}

/** Commands and replies over one socket. */
class Wire {
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private writer: WritableStreamDefaultWriter<Uint8Array>;
  private decoder = new TextDecoder();
  private buffer = '';

  constructor(
    private socket: SmtpSocket,
    private redact: (text: string) => string,
  ) {
    this.reader = socket.readable.getReader();
    this.writer = socket.writable.getWriter();
  }

  async reply(stage: SmtpStage): Promise<Reply> {
    const lines: string[] = [];
    let size = 0;
    for (;;) {
      const end = this.buffer.indexOf('\n');
      if (end < 0) {
        if (this.buffer.length > MAX_REPLY) throw new SmtpError(stage);
        const { value, done } = await this.reader.read();
        if (done) throw new SmtpError(stage, null, this.redact(lines.join(' ')));
        this.buffer += this.decoder.decode(value, { stream: true });
        continue;
      }
      const line = this.buffer.slice(0, end).replace(/\r$/, '');
      this.buffer = this.buffer.slice(end + 1);
      size += line.length;
      const m = /^(\d{3})([ -]?)(.*)$/.exec(line);
      if (!m || size > MAX_REPLY) throw new SmtpError(stage, null, this.redact(line));
      lines.push(m[3] as string);
      if (m[2] !== '-') return { code: Number(m[1]), lines };
    }
  }

  async write(text: string): Promise<void> {
    await this.writer.write(utf8(text));
  }

  /** Sends one command and returns the answer; any other code than `ok` is an SmtpError. */
  async command(line: string, stage: SmtpStage, ok: (code: number) => boolean): Promise<Reply> {
    await this.write(`${line}\r\n`);
    return this.expect(stage, ok);
  }

  async expect(stage: SmtpStage, ok: (code: number) => boolean): Promise<Reply> {
    const r = await this.reply(stage);
    if (!ok(r.code)) throw new SmtpError(stage, r.code, this.redact(oneLine(r.lines.join(' '))).slice(0, 300));
    return r;
  }

  /** Upgrades after a positive STARTTLS answer. Text already received in the clear is an injection: refused. */
  startTls(): SmtpSocket {
    if (this.buffer) throw new SmtpError('tls');
    this.reader.releaseLock();
    this.writer.releaseLock();
    const secure = this.socket.startTls();
    this.socket = secure;
    this.decoder = new TextDecoder();
    this.reader = secure.readable.getReader();
    this.writer = secure.writable.getWriter();
    return secure;
  }
}

const is2xx = (code: number): boolean => code >= 200 && code < 300;

/** Sends one message; throws SmtpError saying which step failed. */
export async function sendSmtp(
  server: SmtpServer,
  msg: SmtpMessage,
  opts: { connect?: SmtpConnect; timeoutMs?: number } = {},
): Promise<void> {
  const mime = buildMime(server, msg);
  const secrets = [server.password, b64(server.password), b64(`\u0000${server.user}\u0000${server.password}`)];
  const redact = (text: string) => secrets.reduce((t, s) => t.split(s).join('***'), text);

  const open: SmtpSocket[] = [];
  let expired = false;
  const track = (s: SmtpSocket) => {
    open.push(s);
    // A dropped connection is reported by the read or write in progress.
    s.closed.catch(() => undefined);
    s.opened.catch(() => undefined);
    if (expired) void s.close().catch(() => undefined);
  };

  const talk = async (): Promise<void> => {
    let stage: SmtpStage = 'connect';
    try {
      const socket = await (opts.connect ?? connectSocket)(server);
      track(socket);
      await socket.opened;
      const wire = new Wire(socket, redact);
      const hello = `EHLO ${domainOf(server.fromEmail)}`;
      await wire.expect(stage, is2xx);
      let features = await wire.command(hello, stage, is2xx);
      if (server.security === 'starttls') {
        stage = 'tls';
        if (!features.lines.some((l) => /^STARTTLS\b/i.test(l))) throw new SmtpError('tls');
        await wire.command('STARTTLS', stage, (c) => c === 220);
        const secure = wire.startTls();
        track(secure);
        await secure.opened;
        features = await wire.command(hello, stage, is2xx);
      }

      stage = 'auth';
      const methods = features.lines.find((l) => /^AUTH[ =]/i.test(l))?.toUpperCase() ?? '';
      if (/\bPLAIN\b/.test(methods) || !/\bLOGIN\b/.test(methods)) {
        await wire.command(`AUTH PLAIN ${b64(`\u0000${server.user}\u0000${server.password}`)}`, stage, is2xx);
      } else {
        await wire.command('AUTH LOGIN', stage, (c) => c === 334);
        await wire.command(b64(server.user), stage, (c) => c === 334);
        await wire.command(b64(server.password), stage, is2xx);
      }

      stage = 'sender';
      await wire.command(`MAIL FROM:<${server.fromEmail}>`, stage, is2xx);
      stage = 'recipient';
      await wire.command(`RCPT TO:<${msg.to}>`, stage, is2xx);
      stage = 'message';
      await wire.command('DATA', stage, (c) => c === 354);
      await wire.command(`${mime}\r\n.`, stage, is2xx);
      // Accepted: nothing after this can undo the delivery.
      await wire.write('QUIT\r\n').catch(() => undefined);
    } catch (err) {
      if (err instanceof SmtpError) throw err;
      throw new SmtpError(stage, null, redact(oneLine(err instanceof Error ? err.message : String(err))).slice(0, 300));
    }
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      reject(new SmtpError('timeout'));
    }, opts.timeoutMs ?? TIMEOUT_MS);
  });
  const talking = talk();
  talking.catch(() => undefined);
  try {
    await Promise.race([talking, timeout]);
  } finally {
    clearTimeout(timer);
    for (const s of open) void s.close().catch(() => undefined);
  }
}

/** What went wrong, in pt-BR, for the admin: what to check plus the server's own answer. */
export function smtpErrorPt(err: unknown): string {
  if (!(err instanceof SmtpError)) return 'Não foi possível enviar o e-mail.';
  const answer = err.reply ? ` Resposta do servidor: ${err.code ? `${err.code} ` : ''}${err.reply}` : '';
  switch (err.stage) {
    case 'connect':
      if (!err.code && err.reply?.includes('proxy request failed, cannot connect to the specified address')) {
        return 'A Cloudflare bloqueou a conexão com o servidor SMTP antes do login. Peça ao provedor um endereço SMTP público sem proxy, com certificado TLS válido. Verifique o DNS do servidor SMTP, não o do site.';
      }
      return `Não foi possível conectar ao servidor. Confira o endereço e a porta.${answer}`;
    case 'tls':
      return `A conexão segura falhou. Tente a porta 465 e confira se o endereço é o que o provedor indica.${answer}`;
    case 'auth':
      return `O servidor não aceitou o usuário e a senha. Confira os dois; alguns provedores (como o Gmail) exigem uma senha de aplicativo.${answer}`;
    case 'sender':
      return `O servidor não aceitou o e-mail do remetente. Ele precisa ser da conta ou do domínio autorizado no provedor.${answer}`;
    case 'recipient':
      return `O servidor não aceitou o endereço de destino.${answer}`;
    case 'message':
      return `O servidor recusou a mensagem.${answer}`;
    case 'timeout':
      return 'O servidor demorou demais para responder. Confira o endereço e a porta.';
  }
}
