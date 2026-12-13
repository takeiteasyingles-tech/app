// Captions of a YouTube scene (PROD, spec 05 "Scene captions"): Take a Look shows the line of the moment
// in English and Portuguese over the video, and fullscreen takes both. The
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
    if (m.func === 'playVideo') tell({ currentTime: 0, playerState: 1 });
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

for (const [name, viewport] of [
  ['desktop', { width: 1366, height: 768 }],
  ['mobile', { width: 390, height: 844 }],
] as const) {
  test(`captions follow the video over the picture (${name})`, async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport,
      // At the project's emulated 2x, Chromium sends fullscreen clicks to a cross-site frame at half
      // their coordinates, so the band's button never gets them (a real window does not do this).
      deviceScaleFactor: 1,
      locale: 'pt-BR',
      serviceWorkers: 'block',
      baseURL: sl.origin,
    });
    const page = await ctx.newPage();
    await openScene(ctx, page, LINES);
    const band = page.locator('.yt-cc-b');
    await expect(band).toHaveCount(0);
    const idle = await page.locator('.pl-yt').boundingBox();
    await page.screenshot({ path: `${OUT}${name}-antes.png` });

    await page.locator('.pl-yt-poster').click();
    await expect(page.locator('.yt-cc.full')).toBeVisible();
    if (REAL) {
      await page.waitForTimeout(9000);
      console.log(`[captions] ${name}: "${await band.innerText()}"`);
    } else {
      await tell(page, { currentTime: 1.5, playerState: 1 });
      await expect(band).toContainText("I'm Emma");
      await expect(band).toContainText('Prazer em te conhecer');
      await expect(band.locator('[lang="en"]')).toHaveCSS('color', 'rgb(51, 204, 255)');
      await expect(band).toHaveCSS('pointer-events', 'none');
      await expect(band).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      // Between two reports of the player the band goes on by itself.
      await tell(page, { currentTime: 3.6, playerState: 1 });
      await expect(band).toContainText('are you from here');
    }
    await page.screenshot({ path: `${OUT}${name}-tela-cheia.png` });

    await page.getByRole('button', { name: 'Sair da tela cheia' }).click();
    await expect(page.locator('.yt-cc.full')).toHaveCount(0);
    await page.waitForTimeout(400);
    await page.locator('.pl-yt').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}${name}-tocando.png` });

    const pic = await page.locator('.pl-yt iframe').boundingBox();
    expect((pic?.width ?? 0) / (pic?.height ?? 1)).toBeCloseTo(16 / 9, 1);
    expect(Math.round(pic?.height ?? 0)).toBe(Math.round(idle?.height ?? 0));

    if (!REAL) {
      // Paused: the line stays.
      await tell(page, { currentTime: 2, playerState: 2 });
      await page.waitForTimeout(2500);
      const now = await band.locator('.yt-cc-t').boundingBox();
      if (!now || !pic) throw new Error('Missing picture or captions');
      expect(now.y).toBeGreaterThanOrEqual(pic.y);
      expect(now.y + now.height).toBeLessThanOrEqual(pic.y + pic.height);
      await expect(band).toContainText("I'm Emma");
    }
    await ctx.close();
  });
}

test('without captions the video is as before', async ({ browser }) => {
  test.skip(REAL);
  const ctx = await browser.newContext({ locale: 'pt-BR', serviceWorkers: 'block', baseURL: sl.origin });
  const page = await ctx.newPage();
  await openScene(ctx, page, undefined);
  await expect(page.locator('.yt-cc')).toHaveCount(0);
  await expect(page.locator('.pl-yt iframe')).not.toHaveAttribute('src', /fs=0/);
  await ctx.close();
});
