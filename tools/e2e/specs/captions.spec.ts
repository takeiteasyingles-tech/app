// Captions of a YouTube scene (PROD, spec 05 "Scene captions"): Take a Look shows the line of the moment
// in English and Portuguese over the video, and fullscreen takes both. On a phone the tap on play opens it
// fullscreen and lying down, as in YouTube's app (spec 05 "Clean YouTube player and phone fullscreen"). The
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

const STYLE = { ...defaultCaptionStyle, en: { ...defaultCaptionStyle.en, color: '#33ccff' } };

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
        sceneCaptionStyle: STYLE,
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
const PHONE = {
  viewport: UP,
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 1,
  locale: 'pt-BR',
  serviceWorkers: 'block',
  baseURL: sl.origin,
} as const;

/** iPhone's Safari has no fullscreen for page elements. */
const asIphone = (ctx: BrowserContext) =>
  ctx.addInitScript(() => {
    Object.defineProperty(Element.prototype, 'requestFullscreen', { value: undefined });
  });

/**
 * iPhone's Safari keeps a fixed element inside the scrolling box it is in, under the header and the
 * footer. Chromium does not, so a clip on that box stands in for it.
 */
const trapInScroll = (page: Page) =>
  page.evaluate(() => {
    const css = new CSSStyleSheet();
    css.replaceSync('.scroll { clip-path: inset(0); }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, css];
  });

/** Nothing of the page is over the scene, at the corners and edges of the screen. */
const expectOnTop = (page: Page, scene: string) =>
  expect
    .poll(() =>
      page.evaluate((sel) => {
        const [w, h] = [innerWidth, innerHeight];
        const at = [
          [6, 6],
          [w - 6, 6],
          [w / 2, 20],
          [w / 2, h - 20],
          [6, h - 6],
          [w - 6, h - 6],
        ];
        return at.filter(([x, y]) => !document.elementFromPoint(x as number, y as number)?.closest(sel));
      }, scene),
    )
    .toEqual([]);

/** The page is upright and the scene fills it lying down (turned 90 degrees). */
async function expectLying(page: Page, scene: string): Promise<void> {
  const el = page.locator(`${scene}.tie-ffull`);
  await expect(el).toBeVisible();
  await expect(el).toHaveCSS('transform', /^matrix\((0|[\d.]+e-\d+), 1, -1, /);
  await expect
    .poll(async () => {
      const b = await el.boundingBox();
      return b && [b.x, b.y, b.width, b.height].map(Math.round);
    })
    .toEqual([0, 0, UP.width, UP.height]);
  await expectOnTop(page, scene);
}

for (const name of ['android', 'android-sem-giro', 'iphone'] as const) {
  test(`on a phone the tap on play opens the scene lying down (${name})`, async ({ browser }) => {
    const ctx = await browser.newContext(PHONE);
    const turns = name === 'android';
    if (name === 'iphone') await asIphone(ctx);
    const page = await ctx.newPage();
    // Android turns the page when asked; "sem-giro" is a browser that refuses to.
    await page.exposeFunction('tieTurn', () => page.setViewportSize(SIDE));
    await page.addInitScript((ok) => {
      Object.defineProperty(ScreenOrientation.prototype, 'lock', {
        value: () =>
          ok ? (window as unknown as { tieTurn: () => Promise<void> }).tieTurn() : Promise.reject(new Error('no')),
      });
    }, turns);
    await openScene(ctx, page, LINES);
    if (!turns) await trapInScroll(page);
    await page.locator('.pl-yt').scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}${name}-em-pe.png` });

    await page.locator('.pl-yt-poster').tap();
    await expect(page.locator('.yt-cc.full')).toBeVisible();
    if (turns) {
      await page.waitForTimeout(600);
      expect(await page.evaluate(() => [innerWidth > innerHeight, !!document.fullscreenElement])).toEqual([true, true]);
      await expect(page.locator('.tie-ffull')).toHaveCount(0);
    } else await expectLying(page, '.yt-cc');
    await follow(page, name);

    // A tap pauses, another goes on, still lying down.
    await page.locator('.yt-shield').tap();
    await expect(page.getByRole('button', { name: 'Continuar' })).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${OUT}${name}-pausado.png` });
    await expect(page.locator('.yt-cc.full')).toBeVisible();

    // Out of fullscreen it is the page again; playing once more lies down once more.
    await page.getByRole('button', { name: 'Sair da tela cheia' }).tap();
    await expect(page.locator('.yt-cc.full')).toHaveCount(0);
    if (turns) await page.setViewportSize(UP);
    await page.locator('.yt-shield').tap({ position: { x: 60, y: 60 } });
    await expect(page.locator('.yt-cc.full')).toBeVisible();
    if (!turns) {
      await expectLying(page, '.yt-cc');
      // The learner turns the phone and the page turns with it: the picture is not turned twice.
      // A large phone on its side is wider than the desktop layout's 900 px: the same player goes on.
      await page.locator('.yt-cc iframe').evaluate((el) => el.setAttribute('data-same', '1'));
      for (const size of [SIDE, { width: 932, height: 430 }, { width: 932, height: 330 }]) {
        await page.setViewportSize(size);
        await page.waitForTimeout(300);
        await expect(page.locator('.yt-cc.tie-ffull')).toHaveCSS('transform', 'none');
        await expect(page.locator('.yt-cc iframe[data-same]')).toHaveCount(1);
        await expectOnTop(page, '.yt-cc');
      }
      await page.screenshot({ path: `${OUT}${name}-girado.png` });
      await page.setViewportSize(UP);
      await expectLying(page, '.yt-cc');
      await page.getByRole('button', { name: 'Sair da tela cheia' }).tap();
      await expect(page.locator('.yt-cc.full')).toHaveCount(0);
      await expect(page.locator('.yt-cc[popover]')).toHaveCount(0);
    }
    await ctx.close();
  });
}

/** Woods & Beans with the video, its lines timed. */
async function withExtraVideo(ctx: BrowserContext): Promise<void> {
  await ctx.addCookies([
    { name: COOKIES.app, value: sessionToken(KEY), url: sl.origin, httpOnly: true, sameSite: 'Lax' },
  ]);
  await ctx.route('**/extra/woods-and-beans.json*', async (route) => {
    const res = await route.fetch();
    const x = (await res.json()) as { lines: object[] };
    const lines = x.lines.map((l, i) => ({ ...l, t: 2 + i * 4, end: 5 + i * 4 }));
    await route.fulfill({ response: res, json: { ...x, sceneYoutube: VIDEO, lines, captionStyle: STYLE } });
  });
  if (!REAL)
    await ctx.route('https://www.youtube-nocookie.com/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: FAKE_PLAYER }),
    );
}

test('an Extra video opens lying down on a phone, except to dub', async ({ browser }) => {
  const ctx = await browser.newContext(PHONE);
  await asIphone(ctx);
  await withExtraVideo(ctx);
  const page = await ctx.newPage();
  await page.goto('/app#/extra/woods-and-beans/assistir');
  const poster = page.locator('.pl-yt-poster');
  await expect(poster).toBeVisible({ timeout: 20_000 });
  await trapInScroll(page);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}extra-em-pe.png` });

  await poster.tap();
  await expectLying(page, '.scene');
  if (REAL) await page.waitForTimeout(5000);
  else await tell(page, { currentTime: 2.5, playerState: 1 });
  // The lesson's caption, in the look staff chose, both languages over the picture.
  const band = page.locator('.scene .yt-cc-b');
  await expect(band).toBeVisible();
  await expect(band.locator('[lang="en"]')).toHaveCSS('color', 'rgb(51, 204, 255)');
  await expect(band.locator('[lang="pt-BR"]')).toBeVisible();
  await page.screenshot({ path: `${OUT}extra-deitado.png` });
  await page.locator('.x-full').tap();
  await expect(page.locator('.scene.tie-ffull')).toHaveCount(0);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}extra-em-pe-legenda.png` });
  await page.getByRole('button', { name: 'EN', exact: true }).tap();
  if (!REAL) {
    await expect(band.locator('[lang="pt-BR"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Sem', exact: true }).tap();
    await expect(band).toHaveCount(0);
    await page.getByRole('button', { name: 'EN+PT', exact: true }).tap();
    // A word of the caption still opens its sheet.
    await band.locator('.w').first().tap();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Fechar', exact: true }).tap();
  }

  // The dub needs the buttons below the picture: it stays on the page.
  await page.goto('/app#/extras');
  await page.goto('/app#/extra/woods-and-beans/assistir');
  await page.getByRole('button', { name: /Dublar/ }).tap();
  await page.getByRole('button', { name: 'Assistir', exact: true }).tap();
  if (!REAL) await expect.poll(() => heard(page)).toContain('playVideo');
  await expect(page.locator('.scene.tie-ffull')).toHaveCount(0);
  await ctx.close();
});

test('an Extra video shows the lesson captions on a computer, with and without fullscreen', async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    deviceScaleFactor: 1,
    locale: 'pt-BR',
    serviceWorkers: 'block',
    baseURL: sl.origin,
  });
  await withExtraVideo(ctx);
  const page = await ctx.newPage();
  await page.goto('/app#/extra/woods-and-beans/assistir');
  await page.locator('.pl-yt-poster').click({ timeout: 20_000 });
  if (REAL) await page.waitForTimeout(5000);
  else await tell(page, { currentTime: 2.5, playerState: 1 });
  const band = page.locator('.scene .yt-cc-b');
  for (const name of ['pagina', 'tela-cheia']) {
    if (name === 'tela-cheia') await page.locator('.x-full').click();
    await page.waitForTimeout(500);
    await expect(band.locator('[lang="pt-BR"]')).toBeVisible();
    await page.screenshot({ path: `${OUT}extra-desktop-${name}.png` });
    const pic = await page.locator('.scene .yt-crop').boundingBox();
    const now = await band.locator('.yt-cc-t').boundingBox();
    if (!now || !pic) throw new Error('Missing picture or captions');
    expect(now.y).toBeGreaterThanOrEqual(pic.y);
    expect(now.y + now.height).toBeLessThanOrEqual(pic.y + pic.height);
  }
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
