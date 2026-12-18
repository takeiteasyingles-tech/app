// A published version reaches a phone that keeps the app (spec 05 "New versions reach the phone"). Two
// production builds, with their service workers, are served in turn by a small server in front of the
// slot: switching it is the deploy. UPDATE_FROM=<dir> starts from another build (e.g. the live one).
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { fixtureStatements } from '@tie/seed/fixtureToSql';
import { COOKIES } from '@tie/shared/constants';
import { namespaceCards, passHash } from '../../parity/src/fixture/sql';
import {
  FIXTURE_PASSWORD,
  isolateState,
  loadFixture,
  nsEmail,
  sessionToken,
  tokenHash,
} from '../../parity/src/fixture/state';
import { applyFixtures } from '../../parity/src/seedSlot';
import { sl } from '../src/slotEnv';

const KEY = 'update-main';
const APP = fileURLToPath(new URL('../../../apps/app/', import.meta.url));
const VITE = fileURLToPath(new URL('../../../node_modules/vite/bin/vite.js', import.meta.url));
const dirOf = (v: string) => join(APP, 'dist', `web-update-${v}`);
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

let server: Server;
let origin = '';
let live = '';
/** Delay of the app's page, for a slow network. */
let pageDelay = 0;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240_000);
  // Any difference in the code gives another entry script; this flag is one.
  await Promise.all(
    (['off', 'on'] as const).map((flag) =>
      promisify(execFile)(process.execPath, [VITE, 'build', '--outDir', `dist/web-update-${flag}`], {
        cwd: APP,
        env: { ...process.env, VITE_MIC_EMBED: flag },
      }),
    ),
  );
  expect(entryOf(dirOf('off'))).not.toBe(entryOf(dirOf('on')));
  const email = nsEmail('ana@parity.test', KEY);
  const state = isolateState(JSON.parse(JSON.stringify(loadFixture())), KEY, email);
  const statements = namespaceCards(
    fixtureStatements(state, {
      email,
      passHash: passHash(FIXTURE_PASSWORD),
      sessionTokenHash: tokenHash(sessionToken(KEY)),
      userId: 'U_E2E_UPDATE',
      now: Date.now(),
    }),
    KEY,
  );
  await applyFixtures(
    sl,
    { sql: `${statements.join('\n')}\n`, users: [], jobs: {}, admin: { email: '', token: '' } },
    () => {},
  );
  server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path.startsWith('/api/') || path.startsWith('/m/')) {
      const headers = { ...req.headers, host: new URL(sl.origin).host };
      if (headers.origin) headers.origin = sl.origin;
      if (headers.referer) headers.referer = `${sl.origin}/`;
      const up = httpRequest(sl.origin + req.url, { method: req.method, headers }, (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      });
      up.on('error', () => res.writeHead(502).end());
      req.pipe(up);
      return;
    }
    let file = join(live, path);
    const page = !existsSync(file) || statSync(file).isDirectory();
    if (page) file = join(live, 'index.html');
    const send = () =>
      res
        .writeHead(200, {
          'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
          'Cache-Control': 'no-cache',
        })
        .end(readFileSync(file));
    if (page && pageDelay) setTimeout(send, pageDelay);
    else send();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  origin = `http://localhost:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => {
  server?.closeAllConnections();
  server?.close();
});

const entryOf = (dir: string) =>
  /<script type="module"[^>]* src="([^"]+)"/.exec(readFileSync(join(dir, 'index.html'), 'utf8'))?.[1];
const entry = (page: Page) =>
  page.evaluate(() => document.querySelector('script[type="module"][src]')?.getAttribute('src'));
const waiting = (page: Page) => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);
/** The app goes to the background and back (headless pages are always visible). */
const visibility = (page: Page, to: 'hidden' | 'visible') =>
  page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, to);

const FROM = process.env.UPDATE_FROM;
const V1 = FROM ?? dirOf('off');
const V2 = dirOf('on');

/** A phone that already used version 1 and keeps it. */
async function phone(
  browser: import('@playwright/test').Browser,
  hash: string,
): Promise<{ ctx: BrowserContext; page: Page }> {
  live = V1;
  pageDelay = 0;
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    locale: 'pt-BR',
    serviceWorkers: 'allow',
  });
  await ctx.addCookies([{ name: COOKIES.app, value: sessionToken(KEY), url: origin, httpOnly: true, sameSite: 'Lax' }]);
  const page = await ctx.newPage();
  await page.goto(`${origin}/app#/${hash}`);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30_000 });
  await expect(page.locator('.app')).toBeVisible();
  expect(await entry(page)).toBe(entryOf(V1));
  return { ctx, page };
}

test('opening the app after a deploy shows the new version at once, without a reload', async ({ browser }) => {
  test.skip(!!FROM);
  const { ctx, page } = await phone(browser, 'inicio');
  await page.close();
  live = V2;
  const again = await ctx.newPage();
  let loads = 0;
  again.on('load', () => loads++);
  await again.goto(`${origin}/app#/inicio`);
  expect(await entry(again)).toBe(entryOf(V2));
  // The worker of the old version leaves by itself, and its files with it.
  const old = entryOf(V1) ?? '';
  await expect
    .poll(() => again.evaluate(async (u) => !!(await caches.match(u, { ignoreSearch: true })), old), {
      timeout: 20_000,
    })
    .toBe(false);
  await again.waitForTimeout(1000);
  expect(loads).toBe(1);
  await ctx.close();
});

test('an app left open in a lesson changes when the learner leaves the lesson', async ({ browser }) => {
  test.skip(!!FROM);
  const { ctx, page } = await phone(browser, 'episodio/1/3');
  await page.touchscreen.tap(195, 60);
  live = V2;
  await visibility(page, 'visible');
  await expect.poll(() => waiting(page), { timeout: 20_000 }).toBe(true);
  await page.touchscreen.tap(195, 60);
  await page.waitForTimeout(1500);
  expect(await entry(page)).toBe(entryOf(V1));
  await page.evaluate(() => {
    location.hash = '#/trilha';
  });
  await expect.poll(() => entry(page).catch(() => ''), { timeout: 15_000 }).toBe(entryOf(V2));
  expect(page.url()).toContain('#/trilha');
  await ctx.close();
});

test('in the background it changes even in a lesson', async ({ browser }) => {
  const { ctx, page } = await phone(browser, 'episodio/1/3');
  await page.touchscreen.tap(195, 60);
  live = V2;
  // Builds from before this rule only look for a new version when the page opens.
  if (FROM) await page.reload();
  else await visibility(page, 'visible');
  await page.touchscreen.tap(195, 60);
  await expect.poll(() => waiting(page), { timeout: 20_000 }).toBe(true);
  expect(await entry(page)).toBe(entryOf(V1));
  await page.waitForTimeout(500);
  await visibility(page, 'hidden');
  await expect.poll(() => entry(page).catch(() => ''), { timeout: 15_000 }).toBe(entryOf(V2));
  await ctx.close();
});

test('offline or on a slow network the copy on the phone opens', async ({ browser }) => {
  test.skip(!!FROM);
  const { ctx, page } = await phone(browser, 'inicio');
  pageDelay = 8000;
  const t = Date.now();
  await page.reload({ waitUntil: 'commit' });
  await expect(page.locator('.app')).toBeVisible();
  expect(Date.now() - t).toBeLessThan(6000);
  pageDelay = 0;
  await ctx.setOffline(true);
  await page.reload();
  await expect(page.locator('.app')).toBeVisible();
  expect(await entry(page)).toBe(entryOf(V1));
  await ctx.close();
});
