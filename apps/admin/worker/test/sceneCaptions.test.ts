// Episode editor → Take a Look → Legendas do vídeo (spec 05 "Scene captions"), against a stubbed Gemini:
// what is sent, the lines that come back, and an actionable reason when it cannot run.
import { adminApi } from '@tie/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Account, ins, resetDb, staff } from './helpers';

const PATH = adminApi.sceneCaptions.run.path;
const KEY = 'AIzaTest0123456789abcdefghijklmnop';
const VIDEO = '40dC6H7FpcQ';
const GEMINI = 'https://generativelanguage.googleapis.com/';

type Sent = { url: string; init?: RequestInit };
function stubGemini(answer: (n: number) => Response): Sent[] {
  const sent: Sent[] = [];
  const real = globalThis.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(GEMINI)) return real(input, init);
    sent.push({ url, init });
    return Promise.resolve(answer(sent.length));
  });
  return sent;
}
const says = (value: unknown) =>
  Response.json({
    candidates: [{ content: { parts: [{ text: 'hmm', thought: true }, { text: JSON.stringify(value) }] } }],
  });
const refuses = (status: number, message: string) => Response.json({ error: { status: 'X', message } }, { status });

describe('scene captions', () => {
  let admin: Account;
  const run = (json: unknown = { video: VIDEO }) => admin.client.json(PATH, { method: 'POST', json });

  beforeEach(async () => {
    await resetDb();
    await ins('feature_flags', {
      key: 'ai.enabled',
      enabled: 1,
      rollout_pct: 100,
      rules: null,
      updated_by: null,
      updated_at: 0,
    });
    admin = await staff(['admin']);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('says the key is missing instead of failing', async () => {
    const sent = stubGemini(() => says({ lines: [] }));
    const res = await run();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ source: 'demo', video: VIDEO, problem: 'no_key', lines: [] });
    expect(sent).toHaveLength(0);
  });

  describe('with a Google key', () => {
    beforeEach(async () => {
      const put = await admin.client.send(adminApi.aiProviders.put.path, { method: 'PUT', json: { google: KEY } });
      expect(put.status).toBe(200);
    });

    it('sends the link and returns clean lines in both languages', async () => {
      const sent = stubGemini(() =>
        says({
          lines: [
            { start: '00:04', end: '00:06', en: 'Nice to meet you.', pt: 'Prazer em te conhecer.' },
            { start: '00:01.5', end: '00:05', en: "Hi, I'm Emma.", pt: 'Oi, eu sou a Emma.' },
          ],
        }),
      );
      const res = await run({ video: VIDEO, title: 'Nice to meet you', cast: ['Emma'], script: ['Hello!'] });
      expect(res.body).toEqual({
        source: 'ia',
        video: VIDEO,
        problem: null,
        lines: [
          { t: 1.5, end: 4, en: "Hi, I'm Emma.", pt: 'Oi, eu sou a Emma.' },
          { t: 4, end: 6, en: 'Nice to meet you.', pt: 'Prazer em te conhecer.' },
        ],
      });
      expect(sent).toHaveLength(1);
      // The key goes in a header, never in the URL.
      expect(sent[0]?.url).not.toContain(KEY);
      expect(new Headers(sent[0]?.init?.headers).get('x-goog-api-key')).toBe(KEY);
      const body = String(sent[0]?.init?.body);
      expect(body).toContain(`https://www.youtube.com/watch?v=${VIDEO}`);
      expect(body).toContain('Emma');
    });

    it('tries the next model when one is retired', async () => {
      const sent = stubGemini((n) => (n === 1 ? refuses(404, 'model not found') : says({ lines: [] })));
      expect((await run()).body).toMatchObject({ source: 'ia', problem: null, lines: [] });
      expect(sent).toHaveLength(2);
      expect(sent[1]?.url).not.toBe(sent[0]?.url);
    });

    it('goes on when Google is busy, cuts the answer or a model is out of quota', async () => {
      const ok = says({ lines: [{ start: '00:01', end: '00:02', en: 'Hi!', pt: 'Oi!' }] });
      const cut = Response.json({ candidates: [{ finishReason: 'RECITATION' }] });
      const sent = stubGemini((n) => [refuses(503, 'overloaded'), cut, ok][n - 1] as Response);
      expect((await run()).body).toMatchObject({ source: 'ia', problem: null, lines: [{ t: 1, en: 'Hi!' }] });
      expect(sent).toHaveLength(3);
      vi.unstubAllGlobals();
      const quota = stubGemini((n) => (n === 1 ? refuses(429, 'Quota exceeded') : says({ lines: [] })));
      expect((await run()).body).toMatchObject({ source: 'ia', problem: null });
      expect(quota).toHaveLength(2);
    });

    it('explains what went wrong', { timeout: 20_000 }, async () => {
      const cases: [() => Response, string][] = [
        [() => refuses(400, 'API key not valid. Please pass a valid API key.'), 'key_refused'],
        [() => refuses(429, 'Quota exceeded'), 'quota'],
        [() => refuses(403, 'The caller does not have permission'), 'video'],
        [() => refuses(500, 'boom'), 'failed'],
        [() => says('not lines'), 'failed'],
      ];
      for (const [answer, problem] of cases) {
        stubGemini(answer);
        const { body } = await run();
        expect(body).toMatchObject({ source: 'demo', problem, lines: [] });
        // Only the vague reason carries Google's own words.
        expect(!!body.detail).toBe(problem === 'failed');
        vi.unstubAllGlobals();
      }
    });
  });

  it('refuses a bad video id and staff without content.edit', async () => {
    expect((await admin.client.send(PATH, { method: 'POST', json: { video: 'x' } })).status).toBe(400);
    const moderator = await staff(['moderator']);
    expect((await moderator.client.send(PATH, { method: 'POST', json: { video: VIDEO } })).status).toBe(403);
  });
});

describe('Extra lines from the video (0028)', () => {
  let admin: Account;
  const LINES = adminApi.sceneCaptions.extraLines.path;

  beforeEach(async () => {
    await resetDb();
    await ins('feature_flags', {
      key: 'ai.enabled',
      enabled: 1,
      rollout_pct: 100,
      rules: null,
      updated_by: null,
      updated_at: 0,
    });
    admin = await staff(['admin']);
    const put = await admin.client.send(adminApi.aiProviders.put.path, { method: 'PUT', json: { google: KEY } });
    expect(put.status).toBe(200);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks who speaks and spells them as the cast does', async () => {
    const sent = stubGemini(() =>
      says({
        lines: [
          { who: 'LUCAS', start: '00:03', end: '00:04.5', en: 'Two lattes and a muffin. Got it.', pt: 'Entendi.' },
          { who: 'Maggie W.', start: '00:01', end: '00:03', en: 'Lucas, table three!', pt: 'Lucas, mesa três!' },
        ],
      }),
    );
    const res = await admin.client.json(LINES, {
      method: 'POST',
      json: { video: VIDEO, title: 'Woods & Beans', cast: ['Maggie', 'Lucas'] },
    });
    expect(res.body).toEqual({
      source: 'ia',
      video: VIDEO,
      problem: null,
      lines: [
        { who: 'Maggie', en: 'Lucas, table three!', pt: 'Lucas, mesa três!', t: 1, end: 3 },
        { who: 'Lucas', en: 'Two lattes and a muffin. Got it.', pt: 'Entendi.', t: 3, end: 4.5 },
      ],
    });
    const body = String(sent[0]?.init?.body);
    expect(body).toContain('"who"');
    expect(body).toContain('Maggie, Lucas');
  });

  it('says why when the AI cannot run', async () => {
    stubGemini(() => refuses(403, 'The caller does not have permission'));
    const res = await admin.client.json(LINES, { method: 'POST', json: { video: VIDEO } });
    expect(res.body).toEqual({ source: 'demo', video: VIDEO, problem: 'video', lines: [] });
    const moderator = await staff(['moderator']);
    expect((await moderator.client.send(LINES, { method: 'POST', json: { video: VIDEO } })).status).toBe(403);
  });
});
