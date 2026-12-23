// Course home: `/` serves the landing page (web/home.html) to every page load, signed in or not, and the
// app lives at /app (worker/src/routes/home.ts); app hash links hop to /app (public/site/hop.js); the
// landing's form puts the visitor on the founder waitlist (POST /api/founders) and opens no account.
import { randomBytes } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { openInvite } from '../src/invite';
import { stubTurnstile } from '../src/turnstile';

test.beforeEach(async ({ context }) => {
  await stubTurnstile(context);
  await context.route('**/api/health', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ai: false }) }),
  );
});

/** Console errors and uncaught exceptions (CSP violations are console errors). */
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

test('a visitor at / gets the course home, with no console or CSP errors', async ({ page }) => {
  const errors = collectErrors(page);
  const res = await page.goto('/');
  expect(res?.headers()['cache-control']).toBe('no-cache');
  expect(res?.headers().vary ?? '').toMatch(/sec-fetch-mode/i);
  await expect(page).toHaveTitle(/Inglês para quem fala português/);
  await expect(page.getByRole('heading', { level: 1, name: /Inglês para quem fala português/i })).toBeVisible();
  await expect(page.locator('#stage')).toHaveCount(0);
  // Launch decision (spec 05 "Founder waitlist"): the header offers the waitlist, not the login.
  await expect(page.locator('.nav .btn-fundador')).toHaveAttribute('href', '#fundadores');
  await expect(page.locator('.nav a[href*="entrar"]')).toHaveCount(0);
  // The demo conversation runs to its result.
  await page.locator('[data-personagem="robert"]').click();
  for (let i = 0; i < 7; i++) await page.locator('#chat-opcoes .opcao').first().click();
  await expect(page.locator('#chat-resultado')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#chat-resultado')).toContainText('pontos com Robert');
  expect(errors).toEqual([]);
});

test('the shell the service worker precaches is never the landing', async ({ request }) => {
  // Its precache fetch of /index.html is redirected to /, carries no session and is not a page load.
  // Getting the landing there made /app#/entrar show the landing (routes/home.ts isPageLoad).
  const precache = { 'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Mode': 'same-origin', Accept: '*/*' };
  for (const path of ['/index.html', '/']) {
    const html = await (await request.get(path, { headers: precache })).text();
    expect(html, path).toContain('id="stage"');
    expect(html, path).not.toContain('form-cadastro');
  }
  const pageLoad = { 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' };
  expect(await (await request.get('/', { headers: pageLoad })).text()).toContain('form-cadastro');
  // The same page load passed on by the service worker (Chromium): still the landing, not the shell
  // (which sent visitors to #/entrar).
  const viaWorker = {
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'navigate',
    Accept: 'text/html,application/xhtml+xml',
  };
  expect(await (await request.get('/', { headers: viaWorker })).text()).toContain('form-cadastro');
  // A session cookie changes neither (the signed-in case with a real session is the sign-up test).
  const cookie = `tie_s=${'A'.repeat(43)}; __Host-tie_s=${'A'.repeat(43)}`;
  expect(await (await request.get('/', { headers: { ...pageLoad, Cookie: cookie } })).text()).toContain(
    'form-cadastro',
  );
  expect(await (await request.get('/', { headers: { ...precache, Cookie: cookie } })).text()).toContain('id="stage"');
});

test('app hash links on / open the app at /app', async ({ page }) => {
  await page.goto('/#/entrar');
  await expect(page).toHaveURL(/\/app#\/entrar$/);
  await expect(page.locator('#login-email')).toBeVisible();
  // The landing's own anchors stay on the landing.
  await page.goto('/#planos');
  await expect(page).toHaveURL(/\/#planos$/);
  await expect(page.locator('#planos')).toBeVisible();
  // With the landing already open, an app hash only changes the fragment: it still hops.
  await page.goto('/#/entrar?esqueci=1');
  await expect(page).toHaveURL(/\/app#\/entrar\?esqueci=1$/);
  await expect(page.locator('#forgot-email')).toBeVisible();
});

test('the landing form joins the founder waitlist, without creating an account', async ({ page, context }) => {
  const id = randomBytes(4).toString('hex');
  const email = `e2e-home-${id}@e2e.test`;
  await page.goto('/');
  const form = page.locator('#form-cadastro');
  await form.getByRole('button').click();
  await expect(form.locator('.campo.invalido')).toHaveCount(4);
  await expect(page.locator('#check-termos')).toHaveClass(/invalido/);

  await page.locator('#f-nome').fill('Bruna Landing');
  await page.locator('#f-apelido').fill('Bru');
  await page.locator('#f-nasc').pressSequentially('21031996');
  await expect(page.locator('#f-nasc')).toHaveValue('21/03/1996');
  await page.locator('#f-email').fill(email);
  await page.locator('#f-termos').check();
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/founders')),
    form.getByRole('button').click(),
  ]);
  expect(res.status()).toBe(200);
  expect(res.request().postDataJSON()).toMatchObject({
    fullName: 'Bruna Landing',
    name: 'Bru',
    birth: '1996-03-21',
    email,
    acceptTerms: true,
  });
  await expect(page.locator('#sucesso')).toContainText('Pronto, Bru!');
  await expect(form).toBeHidden();
  await expect(page).toHaveURL(/\/$/);
  expect((await context.cookies()).some((c) => /tie_s$/.test(c.name))).toBe(false);

  // The same address again: the page says it is already listed and offers another one.
  await page.reload();
  await page.locator('#f-nome').fill('Bruna Landing');
  await page.locator('#f-apelido').fill('Bru');
  await page.locator('#f-nasc').pressSequentially('21031996');
  await page.locator('#f-email').fill(email);
  await page.locator('#f-termos').check();
  await form.getByRole('button').click();
  await expect(page.locator('#sucesso')).toContainText('Você já está na lista');
  await expect(page.locator('#s-entrar')).toBeHidden();
  await page.locator('#s-outro').click();
  await expect(form).toBeVisible();
  await expect(page.locator('#f-email')).toHaveValue('');
});

test('signed in through an invitation, / is still the course home', async ({ page, context }) => {
  const email = `e2e-home-${randomBytes(4).toString('hex')}@e2e.test`;
  await openInvite(page, email);
  await page.locator('#onb-fullname').fill('Bruna Landing');
  await page.locator('#onb-name').fill('Bru');
  await page.locator('#onb-birth').fill('1996-03-21');
  await page.locator('#onb-email').fill(email);
  await page.locator('#onb-pass').fill(`e2e-${randomBytes(6).toString('hex')}`);
  await page
    .getByRole('button', { name: /^Continuar/ })
    .first()
    .click();
  await expect(page).toHaveURL(/#\/cadastro\/2$/, { timeout: 20_000 });

  // Signed in, / is still the course home; the app goes on at /app.
  expect((await context.cookies()).some((c) => /tie_s$/.test(c.name))).toBe(true);
  await page.goto('/');
  await expect(page.locator('#form-cadastro')).toBeVisible();
  await expect(page.locator('#stage')).toHaveCount(0);
  await page.goto('/app');
  await expect(page.locator('#stage')).toHaveCount(1);
  await expect(page).toHaveURL(/\/app#\/cadastro\/\d$/, { timeout: 20_000 });
});

test('phone: the header fits at 360px and the page never scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await expect(page.locator('.nav .btn-cta')).toBeVisible();
  // Against the 360 px viewport, not innerWidth: with isMobile the layout viewport grows to fit wider
  // content, so scrollWidth - innerWidth stays 0 even when the page scrolls sideways.
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(360);
  const header = await page.evaluate(() => {
    const r = (s: string) => document.querySelector(s)?.getBoundingClientRect();
    return {
      cta: r('.nav .btn-cta')?.right ?? 0,
      logo: r('.logo img')?.right ?? 0,
      ctaLeft: r('.nav .btn-cta')?.left ?? 0,
    };
  });
  expect(header.cta).toBeLessThanOrEqual(360);
  expect(header.ctaLeft).toBeGreaterThan(header.logo);
});

test('the series video loads nothing from YouTube until its cover is clicked', async ({ page, context }) => {
  const asked: string[] = [];
  await context.route(/^https:\/\/[^/]*(youtube|ytimg)/, (route) => {
    asked.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'text/html', body: '' });
  });
  const errors = collectErrors(page);
  await page.goto('/');
  const cover = page.locator('#serie a[data-youtube]');
  await cover.scrollIntoViewIfNeeded();
  await expect(cover).toHaveAttribute('href', 'https://www.youtube.com/watch?v=1QmEqdJw9DI');
  expect(asked).toEqual([]);
  await cover.click();
  await expect(page.locator('#serie iframe')).toHaveAttribute(
    'src',
    /^https:\/\/www\.youtube-nocookie\.com\/embed\/1QmEqdJw9DI\?.*autoplay=1$/,
  );
  await expect(cover).toHaveCount(0);
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('Termos and Privacidade open over the landing, from the form and the footer', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  for (const place of ['#check-termos', '.site-footer']) {
    const termos = page.locator(`${place} a[data-doc="termos"]`);
    await termos.click();
    await expect(dialog).toHaveAccessibleName('Termos de Uso');
    await expect(dialog).toContainText('Os 4 primeiros episódios são gratuitos para sempre.');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(termos).toBeFocused();

    await page.locator(`${place} a[data-doc="privacidade"]`).click();
    await expect(dialog).toHaveAccessibleName('Política de Privacidade');
    // The text scrolls to its end inside the window.
    const last = dialog.getByText(/contato@takeiteasyingles\.com\.br/);
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
    await dialog.getByRole('button', { name: 'Fechar' }).click();
    await expect(dialog).toHaveCount(0);
  }
  // A click outside closes it too. Reading the Termos never ticks the box, nor leaves the landing.
  await page.locator('#check-termos a[data-doc="termos"]').click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#f-termos')).not.toBeChecked();
  await expect(page).toHaveURL(/\/$/);
  expect(page.context().pages()).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('the phone mockups show the app screenshots', async ({ page }) => {
  await page.goto('/');
  const shots = page.locator('.video-slot.phone img');
  await expect(shots).toHaveCount(6);
  for (const img of await shots.all()) {
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(600);
    expect((await img.getAttribute('alt'))?.length).toBeGreaterThan(5);
  }
  const box = await page.locator('.video-slot.phone').first().boundingBox();
  expect(box?.width).toBeGreaterThan(200);
});
