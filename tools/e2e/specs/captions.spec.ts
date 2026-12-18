// Captions of a YouTube scene (PROD, spec 05 "Scene captions"): Take a Look shows the line of the moment
// in English and Portuguese over the video, and fullscreen takes both. A phone held upright does not play
// it: a padlock asks for the phone to be turned (spec 05 "Clean YouTube player and phone fullscreen"). The
// published episode gets its video and lines by routing its JSON, and YouTube is a stand-in page that
// speaks the player's postMessage protocol (CAPTIONS_REAL_YT=1 plays the real one, for a look by eye;
// screenshots go to out/captions/).
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { fixtureStatements } from '@tie/seed/fixtureToSql';
import { COOKIES } from '@tie/shared/constants';
import { defaultCaptionStyle } from '@tie/shared/domain/captions';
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

const KEY = 'captions-main';
const VIDEO = '40dC6H7FpcQ';
const REAL = process.env.CAPTIONS_REAL_YT === '1';
const OUT = fileURLToPath(new URL('../out/captions/', import.meta.url));
const LINES = [
  { t: 1, end: 4, en: "Hi, I'm Emma. Nice to meet you!", pt: 'Oi, eu sou a Emma. Prazer em te conhecer!' },
  {
    t: 4,
    end: 60,
    en: 'So, are you from here, or did you just move to the neighborhood?',
    pt: 'Então, você é daqui ou acabou de se mudar para o bairro?',
  },
];

/** Answers "listening" and "playVideo" like YouTube's player; window.tell() sends what the test wants. */
const FAKE_PLAYER = `<!doctype html><body style="margin:0;background:#345"><script>
  window.tell = (info) => parent.postMessage(JSON.stringify({ event: 'infoDelivery', info }), '*');
  window.heard = [];
  addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    window.heard.push(m.func || m.event);
    if (m.event === 'listening') tell({ currentTime: 0, playerState: -1 });
    if (m.func === 'playVideo') tell({ playerState: 1 });
    if (m.func === 'pauseVideo') tell({ playerState: 2 });
  });
</script>`;

test.beforeAll(async () => {
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  const email = nsEmail('ana@parity.test', KEY);
  const state = isolateState(JSON.parse(JSON.stringify(loadFixture())), KEY, email);
  const statements = namespaceCards(
    fixtureStatements(state, {
      email,
      passHash: passHash(FIXTURE_PASSWORD),
      sessionTokenHash: tokenHash(sessionToken(KEY)),
      userId: 'U_E2E_CAPTIONS',
      now: Date.now(),
    }),
    KEY,
  );
  await applyFixtures(
    sl,
    { sql: `${statements.join('\n')}\n`, users: [], jobs: {}, admin: { email: '', token: '' } },
    (m) => console.log(`[captions] ${m}`),
  );
});

async function openScene(ctx: BrowserContext, page: Page, sceneCaptions: typeof LINES | undefined): Promise<void> {
  await ctx.addCookies([
    { name: COOKIES.app, value: sessionToken(KEY), url: sl.origin, httpOnly: true, sameSite: 'Lax' },
  ]);
  await ctx.route('**/ep/1.json*', async (route) => {
    const res = await route.fetch();
    await route.fulfill({
      response: res,
      json: {
        ...(await res.json()),
        sceneVideo: null,
        lookAudio: null,
        sceneYoutube: VIDEO,
        sceneCaptions,
        sceneCaptionStyle: { ...defaultCaptionStyle, en: { ...defaultCaptionStyle.en, color: '#33ccff' } },
      },
    });
  });
  if (!REAL) {
    await ctx.route('https://www.youtube-nocookie.com/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: FAKE_PLAYER }),
    );
  }
  await page.goto('/app#/episodio/1/3');
  await expect(page.locator('.pl-yt iframe')).toBeVisible({ timeout: 20_000 });
}

const player = (page: Page) => {
  const f = page.frames().find((x) => x.url().includes('youtube-nocookie'));
  if (!f) throw new Error('no player frame');
  return f;
};
const tell = (page: Page, info: Record<string, number>) =>
  player(page).evaluate((i) => (window as unknown as { tell: (x: unknown) => void }).tell(i), info);

const heard = (page: Page) => player(page).evaluate(() => (window as unknown as { heard: string[] }).heard);

/** The line of the moment, or with the real player a few pictures of what it shows. */
async function follow(page: Page, name: string): Promise<void> {
  const band = page.locator('.yt-cc-b');
  if (REAL) {
    for (const s of [1, 2, 3, 9]) {
      await page.waitForTimeout(s === 9 ? 6000 : 1000);
      await page.screenshot({ path: `${OUT}${name}-real-${s}s.png` });
    }
    return;
  }
  await tell(page, { currentTime: 1.5, playerState: 1 });
  await expect(band).toContainText("I'm Emma");
  await expect(band).toContainText('Prazer em te conhecer');
  await expect(band.locator('[lang="en"]')).toHaveCSS('color', 'rgb(51, 204, 255)');
  await expect(band).toHaveCSS('pointer-events', 'none');
  // Between two reports of the player the band goes on by itself.
  await tell(page, { currentTime: 3.6, playerState: 1 });
  await expect(band).toContainText('are you from here');
  await page.screenshot({ path: `${OUT}${name}-tela-cheia.png` });
}

test('captions follow the video over the picture (desktop)', async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    deviceScaleFactor: 1,
    locale: 'pt-BR',
    serviceWorkers: 'block',
    baseURL: sl.origin,
  });
  const page = await ctx.newPage();
  await openScene(ctx, page, LINES);
  const band = page.locator('.yt-cc-b');
  await expect(band).toHaveCount(0);
  await expect(page.locator('.yt-turn')).toHaveCount(0);

  await page.locator('.pl-yt-poster').click();
  await expect(page.locator('.yt-cc.full')).toBeVisible();
  await follow(page, 'desktop');

  // A tap pauses it and shows our controls.
  await page.locator('.yt-shield').click({ position: { x: 100, y: 100 } });
  await expect(page.getByRole('button', { name: 'Continuar' })).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}desktop-pausado.png` });
  await page.getByRole('button', { name: 'Sair da tela cheia' }).click();
  await expect(page.locator('.yt-cc.full')).toHaveCount(0);
  await page.waitForTimeout(400);

  const pic = await page.locator('.yt-crop').boundingBox();
  expect((pic?.width ?? 0) / (pic?.height ?? 1)).toBeCloseTo(16 / 9, 1);
  if (!REAL) {
    const now = await band.locator('.yt-cc-t').boundingBox();
    if (!now || !pic) throw new Error('Missing picture or captions');
    expect(now.y).toBeGreaterThanOrEqual(pic.y);
    expect(now.y + now.height).toBeLessThanOrEqual(pic.y + pic.height);
  }
  await ctx.close();
});

const UP = { width: 390, height: 844 };
const SIDE = { width: 844, height: 390 };
for (const [name, native] of [
  ['android', true],
  ['iphone', false],
] as const) {
  test(`a phone plays the scene only sideways (${name})`, async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: UP,
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 1,
      locale: 'pt-BR',
      serviceWorkers: 'block',
      baseURL: sl.origin,
    });
    // iPhone's Safari has no fullscreen for page elements.
    if (!native)
      await ctx.addInitScript(() => {
        Object.defineProperty(Element.prototype, 'requestFullscreen', { value: undefined });
      });
    const page = await ctx.newPage();
    await openScene(ctx, page, LINES);
    const lock = page.locator('.yt-turn');
    await expect(lock).toContainText('Vire o celular para assistir');
    await expect(page.locator('.pl-yt-poster')).toBeDisabled();
    await page.locator('.pl-yt').scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}${name}-em-pe.png` });

    // Sideways: the scene covers the screen, ready for the tap.
    await page.setViewportSize(SIDE);
    await expect(lock).toHaveCount(0);
    await expect(page.locator('.yt-cc.tie-ffull')).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}${name}-deitado.png` });
    await page.locator('.pl-yt-poster').tap();
    await expect(page.locator('.yt-cc.full')).toBeVisible();
    await follow(page, name);

    // Upright again: it stops and the padlock is back; sideways, it goes on from there.
    if (native) await page.evaluate(() => document.exitFullscreen().catch(() => {}));
    await page.setViewportSize(UP);
    await expect(lock).toBeVisible();
    await expect(page.locator('.yt-cc.full')).toHaveCount(0);
    if (!REAL) expect(await heard(page)).toContain('pauseVideo');
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}${name}-em-pe-de-novo.png` });
    await page.setViewportSize(SIDE);
    await expect(lock).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Continuar' })).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}${name}-pausado.png` });
    await page.locator('.yt-shield').tap({ position: { x: 100, y: 100 } });
    await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
    await ctx.close();
  });
}

test('an Extra video waits for the phone sideways, except to dub', async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: UP,
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
    locale: 'pt-BR',
    serviceWorkers: 'block',
    baseURL: sl.origin,
  });
  await ctx.addInitScript(() => {
    Object.defineProperty(Element.prototype, 'requestFullscreen', { value: undefined });
  });
  await ctx.addCookies([
    { name: COOKIES.app, value: sessionToken(KEY), url: sl.origin, httpOnly: true, sameSite: 'Lax' },
  ]);
  await ctx.route('**/extra/woods-and-beans.json*', async (route) => {
    const res = await route.fetch();
    const x = (await res.json()) as { lines: object[] };
    const lines = x.lines.map((l, i) => ({ ...l, t: 2 + i * 4, end: 5 + i * 4 }));
    await route.fulfill({ response: res, json: { ...x, sceneYoutube: VIDEO, lines } });
  });
  if (!REAL)
    await ctx.route('https://www.youtube-nocookie.com/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: FAKE_PLAYER }),
    );
  const page = await ctx.newPage();
  await page.goto('/app#/extra/woods-and-beans/assistir');
  const lock = page.locator('.yt-turn');
  await expect(lock).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}extra-em-pe.png` });
  await page.getByRole('button', { name: 'Assistir', exact: true }).tap();
  await expect(page.getByText('Vire o celular para assistir ao vídeo.')).toBeVisible();
  if (!REAL) expect(await heard(page)).not.toContain('playVideo');

  // The dub needs the buttons below the picture: no padlock there.
  const dub = page.getByRole('button', { name: /Dublar/ });
  await dub.tap();
  await expect(lock).toHaveCount(0);
  await dub.tap();
  await expect(lock).toBeVisible();

  await page.setViewportSize(SIDE);
  await expect(lock).toHaveCount(0);
  await expect(page.locator('.scene.tie-ffull')).toBeVisible();
  await page.locator('.pl-yt-poster').tap();
  if (REAL) await page.waitForTimeout(5000);
  else await tell(page, { currentTime: 2.5, playerState: 1 });
  await expect(page.locator('.scene .sub')).toBeVisible();
  await page.screenshot({ path: `${OUT}extra-deitado.png` });
  await page.setViewportSize(UP);
  await expect(lock).toBeVisible();
  await expect(page.locator('.scene.tie-ffull')).toHaveCount(0);
  await ctx.close();
});

test("without captions: only the picture, none of YouTube's controls", async ({ browser }) => {
  test.skip(REAL);
  const ctx = await browser.newContext({ locale: 'pt-BR', serviceWorkers: 'block', baseURL: sl.origin });
  const page = await ctx.newPage();
  await openScene(ctx, page, undefined);
  await expect(page.locator('.yt-cc-b')).toHaveCount(0);
  await expect(page.locator('.pl-yt iframe')).toHaveAttribute('src', /controls=0/);
  await ctx.close();
});
