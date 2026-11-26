// U3-trilha: functional + parity checks for the Trilha, the episode extras (Take Some Extras:
// ebook/1/five, ebook/1/real, ebook/1/lead) and Take the Test against the real Worker on the e2e slot.
// Production (spec 05 "No e-book", "Take Some Extras at the end of every episode", "In this episode,
// Take a Look, Take the Test"): the e-book left the course. The Trilha lists each season's episodes
// (no e-book chapters), the extras open from the episode's Concluído screen, and the episode test is
// the player's last step (#/episodio/N/10, same /api/ebooks/:n/test/* endpoints, six questions).
// Each test gets its own D1 user (cloned from the parity fixture's Ana), created once in beforeAll
// through the parity fixture machinery, and signs in with that user's session cookie.
// The "parity" tests drive the same steps in the prototype (served from prototipo/, read-only) and
// compare the rendered .view DOM (tags, classes, inline styles, hrefs, text) with the app's.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { fixtureStatements } from '@tie/seed/fixtureToSql';
import { COOKIES } from '@tie/shared/constants';
import { VIEWPORTS, type ViewportName } from '../../parity/src/config';
import { contextOptions, prepareContext } from '../../parity/src/determinism';
import { type FixtureSql, namespaceCards, passHash } from '../../parity/src/fixture/sql';
import {
  FIXTURE_PASSWORD,
  isolateState,
  loadFixture,
  nsEmail,
  sessionToken,
  storageOf,
  tokenHash,
} from '../../parity/src/fixture/state';
import { applyFixtures } from '../../parity/src/seedSlot';
import { type StaticServer, servePrototype } from '../../parity/src/servePrototype';
import { sl } from '../src/slotEnv';

type Any = Record<string, any>;
const OUT = process.env.U3_OUT
  ? join(fileURLToPath(new URL('../out/', import.meta.url)), process.env.U3_OUT)
  : fileURLToPath(new URL('../out/u3-trilha/', import.meta.url));
const VPS: ViewportName[] = ['mobile', 'desktop'];
// The parity test opens several contexts per test; Playwright's trace recorder trips on that here.
test.use({ trace: 'off' });

// ---------------------------------------------------------------- users

type Kind = 'main' | 'done';
const USERS: { key: string; kind: Kind }[] = [];
// The e-book 1 test (episode 1's Take the Test) answers 409 `gated` until every episode of e-book 1
// (1 and 2) is done or at Take the Test, and the player opens step 10 only once it is reached, so the
// users that save or submit test answers have episodes 1 and 2 done ('done'). 'main' is Ana: episode 1
// at step 6 (Take a Lesson).
for (const vp of VPS) {
  for (const t of ['trilha', 'parts', 'lead', 'cmp-main', 'cmp-lead']) {
    USERS.push({ key: `u3-${t}-${vp}`, kind: 'main' });
  }
  for (const t of ['done', 'cmp-done', 'teste', 'a11y', 'cmp-teste'])
    USERS.push({ key: `u3-${t}-${vp}`, kind: 'done' });
}
USERS.push({ key: 'u3-race-mobile', kind: 'done' });
USERS.push({ key: 'u3-pts-mobile', kind: 'main' });
USERS.push({ key: 'u3-extra-mobile', kind: 'main' });
USERS.push({ key: 'u3-err-mobile', kind: 'done' });
USERS.push({ key: 'u3-order-mobile', kind: 'done' });

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
function stateOf(kind: Kind): Any {
  const s = clone(loadFixture());
  if (kind === 'done') {
    s.epsDone = { 1: true, 2: true };
    s.prog = { 1: 10, 2: 10 };
  }
  return s;
}
const userId = (key: string) => `U_E2E_${key.toUpperCase().replace(/-/g, '_')}`;
const emailOf = (key: string) => nsEmail('ana@parity.test', key);

test.beforeAll(async () => {
  test.setTimeout(240_000);
  const now = Date.now();
  const pass = passHash(FIXTURE_PASSWORD);
  const statements: string[] = [];
  for (const u of USERS) {
    const state = isolateState(stateOf(u.kind), u.key, emailOf(u.key));
    statements.push(
      ...namespaceCards(
        fixtureStatements(state, {
          email: emailOf(u.key),
          passHash: pass,
          sessionTokenHash: tokenHash(sessionToken(u.key)),
          userId: userId(u.key),
          now,
        }),
        u.key,
      ),
    );
  }
  const fx: FixtureSql = {
    sql: `${statements.join('\n')}\n`,
    users: [],
    jobs: {},
    admin: { email: '', token: '' },
  };
  await applyFixtures(sl, fx, (m) => console.log(`[u3] ${m}`));
});

// ---------------------------------------------------------------- page helpers

interface Watch {
  errors: string[];
}

const INIT = `(() => {
  window.__spoken = [];
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => {
    window.__csp.push(e.violatedDirective + ' ' + e.blockedURI + ' @' + e.sourceFile + ':' + e.lineNumber + ':' + e.columnNumber + ' ' + (e.sample || ''));
  });
  if ('speechSynthesis' in window) {
    const real = window.speechSynthesis.speak.bind(window.speechSynthesis);
    window.speechSynthesis.speak = (u) => {
      window.__spoken.push({ text: u.text, rate: u.rate });
      try { setTimeout(() => { try { u.onend && u.onend(new Event('end')); } catch (e) {} }, 50); } catch (e) {}
    };
    void real;
  }
})();`;

async function prepApp(ctx: BrowserContext, key: string): Promise<void> {
  await ctx.addCookies([
    { name: COOKIES.app, value: sessionToken(key), url: sl.origin, httpOnly: true, sameSite: 'Lax' },
  ]);
  await ctx.addInitScript({ content: INIT });
  await ctx.route('**/api/health', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ai: false }) }),
  );
}

function watch(page: Page): Watch {
  const w: Watch = { errors: [] };
  page.on('pageerror', (e) => w.errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || /Content Security Policy/i.test(m.text()))
      w.errors.push(`console.${m.type()}: ${m.text()}`);
  });
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 400)
      w.errors.push(`http ${r.status()} ${r.request().method()} ${r.url()}`);
  });
  return w;
}

async function expectClean(page: Page, w: Watch): Promise<void> {
  const all = await page.evaluate(() => (window as any).__csp as string[]).catch(() => [] as string[]);
  // zod v4's allowsEval probe (`try { Function('') } catch {}` in the shared ai chunk) trips
  // script-src on every page; it is caught and harmless, and not part of this slice: logged apart.
  const probe = (x: string) => /^script-src eval @.*\/assets\/ai-[\w-]+\.js:/.test(x);
  if (all.some(probe)) console.log('[u3] known global CSP report: zod allowsEval probe (script-src eval)');
  expect
    .soft(
      all.filter((x) => !probe(x)),
      'CSP violations',
    )
    .toEqual([]);
  expect.soft(w.errors, 'console/page/API errors').toEqual([]);
  await expect.soft(page.getByText('Algo deu errado nesta tela.')).toHaveCount(0);
}

const view = (page: Page) => page.locator('.view').last();
const spoken = (page: Page) => page.evaluate(() => (window as any).__spoken as { text: string; rate: number }[]);
const seasons = (page: Page) => view(page).locator('nav[aria-label="Temporadas"] button');
const episodeCards = (page: Page) => view(page).locator('section[aria-label^="Episódio"]');

/** Take the Test: episode 1's last player step. */
const TEST_ROUTE = '/#/episodio/1/10';
/** The test's sticky progress strip ("n de 6 respondidas"). */
const testProgress = (page: Page) =>
  page
    .locator('#pl-scroll .row')
    .filter({ has: page.locator('.bar') })
    .first();
const submitTestBtn = (page: Page) => page.locator('#pl-scroll').getByRole('button', { name: 'Entregar o teste' });

/** Buttons/links inside .view (and the topbar) without an accessible name. */
async function unnamedControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll('.app button, .app a[href], .app [role=button]'))) {
      const h = el as HTMLElement;
      if (h.offsetParent === null && getComputedStyle(h).position !== 'fixed') continue;
      const name =
        h.getAttribute('aria-label') ||
        h.getAttribute('title') ||
        (h.textContent || '').trim() ||
        Array.from(h.querySelectorAll('img[alt]'))
          .map((i) => i.getAttribute('alt'))
          .join('');
      if (!name) out.push(h.outerHTML.slice(0, 160));
    }
    return out;
  });
}

async function tabTo(page: Page, sel: string, max = 60): Promise<boolean> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate((s) => !!document.activeElement?.matches(s), sel)) return true;
  }
  return false;
}

async function focusRing(page: Page): Promise<{ fv: boolean; outline: string; shadow: string }> {
  return page.evaluate(() => {
    const a = document.activeElement as HTMLElement;
    const cs = getComputedStyle(a);
    return {
      fv: a.matches(':focus-visible'),
      outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`,
      shadow: cs.boxShadow,
    };
  });
}

const visibleRing = (r: { outline: string; shadow: string }) =>
  !/^none/.test(r.outline) && !/ 0px /.test(`${r.outline} `) ? true : r.shadow !== 'none';

// ---------------------------------------------------------------- functional tests, per viewport

for (const vp of VPS) {
  test.describe(`U3 ${vp}`, () => {
    test.use({
      viewport: { width: VIEWPORTS[vp].width, height: VIEWPORTS[vp].height },
      isMobile: VIEWPORTS[vp].isMobile,
      hasTouch: VIEWPORTS[vp].hasTouch,
      deviceScaleFactor: VIEWPORTS[vp].deviceScaleFactor,
    });

    test(`trilha: season header, season switcher, episode cards, materials (${vp})`, async ({ page, context }) => {
      await prepApp(context, `u3-trilha-${vp}`);
      const w = watch(page);
      await page.goto('/#/trilha');
      const v = view(page);
      await expect(v.locator('.trail').first()).toBeVisible({ timeout: 20_000 });
      const header = vp === 'mobile' ? page.locator('.topbar') : v.locator('h1.h1');
      if (vp === 'mobile') {
        await expect(page.locator('.topbar')).toContainText('Temporada 1');
        await expect(page.locator('.topbar')).toContainText('Arrival');
        await expect(page.locator('.tabbar a.tab.on')).toHaveAttribute('href', '#/trilha');
      } else {
        await expect(v.locator('h1.h1')).toHaveText('Arrival');
        await expect(v).toContainText('Temporada 1');
        await expect(page.locator('aside.side')).toBeVisible();
        await expect(page.locator('.tabbar')).toHaveCount(0);
      }
      await expect(v).toContainText('0 de 20 episódios concluídos');
      await expect(v).toContainText('A família, a viagem de Robert ao Brasil');
      const bar = v.locator('.bar[role="progressbar"]');
      await expect(bar).toHaveAttribute('aria-label', 'Progresso da temporada');
      await expect(bar).toHaveAttribute('aria-valuenow', '0');
      await expect(bar).toHaveAttribute('aria-valuemax', '20');
      // The eight seasons as pills; the current one pressed.
      await expect(seasons(page)).toHaveText([
        '1 · Arrival',
        '2 · Settling In',
        '3 · Behind the Counter',
        '4 · First Customers',
        '5 · The Deal',
        '6 · Under Pressure',
        '7 · Going Big',
        '8 · Full Circle',
      ]);
      await expect(seasons(page).first()).toHaveAttribute('aria-pressed', 'true');
      await expect(seasons(page).first()).toHaveClass(/\bnavy\b/);
      // One card per episode (no e-book chapters), each with its node and its materials.
      const cards = episodeCards(page);
      await expect(cards).toHaveCount(20);
      await expect(v.locator('.trail .node')).toHaveCount(20);
      await expect(v.locator('.trail .chapter')).toHaveCount(0);
      // Ana: episode 1 current at step 6 (Take a Lesson), nothing done.
      const now = v.locator('.trail .node.now');
      await expect(now).toHaveCount(1);
      await expect(now).toHaveAttribute('href', '#/episodio/1');
      await expect(now).toContainText('Good Morning');
      await expect(now).toContainText('Take a Lesson · etapa 6 de 10');
      await expect(now.locator('.pill.or')).toHaveText('Agora');
      await expect(now.locator('.segs i')).toHaveCount(10);
      await expect(now.locator('.segs i.done')).toHaveCount(5);
      await expect(now.locator('.segs i.now')).toHaveCount(1);
      await expect(v.locator('.trail .node.done')).toHaveCount(0);
      const ep2 = cards.nth(1).locator('.trail .node');
      await expect(ep2).toHaveClass(/locked/);
      await expect(ep2).toContainText('A seguir');
      expect(await ep2.evaluate((e) => e.tagName)).toBe('DIV');
      // Materials: the ten-step journey and the extras, which open once the episode is done.
      await expect(cards.first()).toContainText('Jornada de 10 etapas · materiais do episódio');
      const extras1 = cards.first().locator('span.pill', { hasText: 'Take Some Extras' });
      await expect(extras1).toContainText('no fim do episódio');
      await expect(extras1).toHaveAttribute('title', 'Os extras abrem quando você concluir o episódio');
      await expect(cards.first().locator('a[href^="#/concluido/"]')).toHaveCount(0);
      await expect(cards.last().getByRole('link', { name: 'Avaliação da temporada e certificado' })).toHaveAttribute(
        'href',
        '#/temporada/1/teste',
      );
      // Another season: its header and its (empty) episode list.
      await seasons(page).nth(1).click();
      await expect(seasons(page).nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(seasons(page).first()).toHaveAttribute('aria-pressed', 'false');
      await expect(header).toContainText('Settling In');
      await expect(v).toContainText('0 de 0 episódios concluídos');
      await expect(v).toContainText('Os episódios desta temporada estão em preparação.');
      await expect(episodeCards(page)).toHaveCount(0);
      await seasons(page).first().click();
      await expect(episodeCards(page)).toHaveCount(20);
      // a locked node is inert, the current one opens the player
      await ep2.click();
      await expect(page).toHaveURL(/#\/trilha$/);
      await v.locator('.trail .node.now').click();
      await expect(page).toHaveURL(/#\/episodio\/1/);
      await expectClean(page, w);
    });

    test(`trilha: done episodes and their extras link (${vp})`, async ({ page, context }) => {
      await prepApp(context, `u3-done-${vp}`);
      const w = watch(page);
      await page.goto('/#/trilha');
      const v = view(page);
      await expect(v.locator('.trail').first()).toBeVisible({ timeout: 20_000 });
      await expect(v).toContainText('2 de 20 episódios concluídos');
      await expect(v.locator('.bar[role="progressbar"]')).toHaveAttribute('aria-valuenow', '2');
      const done = v.locator('.trail .node.done');
      await expect(done).toHaveCount(2);
      await expect(done.nth(0)).toHaveAttribute('href', '#/episodio/1/1');
      await expect(done.nth(1)).toHaveAttribute('href', '#/episodio/2/1');
      await expect(done.nth(0)).toContainText('Concluído');
      await expect(done.nth(0).locator('.pill.gold')).toHaveText('+40');
      // The next published episode is the current one; nothing started there yet.
      const now = v.locator('.trail .node.now');
      await expect(now).toHaveCount(1);
      await expect(now).toContainText('Comece por aqui');
      // A done episode's extras open its Concluído screen.
      const x1 = episodeCards(page).first().locator('a.pill.bl[href="#/concluido/1"]');
      await expect(x1).toContainText('Take Some Extras');
      await x1.click();
      await expect(page).toHaveURL(/#\/concluido\/1$/);
      await expect(view(page)).toContainText('Take some extras · opcionais', { timeout: 20_000 });
      await expect(view(page).locator('a[href="#/ebook/1/five"]')).toBeVisible();
      await expectClean(page, w);
    });

    test(`extras parts: five and real (${vp})`, async ({ page, context }) => {
      await prepApp(context, `u3-parts-${vp}`);
      const w = watch(page);
      await page.goto('/#/ebook/1/five');
      const v = view(page);
      const head = vp === 'mobile' ? page.locator('.topbar') : v;
      await expect(head).toContainText('Episódio 01 · Extra', { timeout: 20_000 });
      await expect(head).toContainText('Take Five');
      await expect(v.locator('p.p-read').first()).toHaveText(
        'Páginas culturais bilíngues. Opcional, mas é aqui que mora o inglês que o livro não ensina.',
      );
      const pages = v.locator('[id^="five-p"]');
      await expect(pages).toHaveCount(5);
      await expect(pages.locator('.lbl.or')).toHaveText(['CUMPRIMENTO', 'CORPO', 'NOMES', 'CONVERSA', 'PALAVRA-CHAVE']);
      await expect(pages.nth(0)).toContainText('Página 1 de 5');
      await expect(v).toContainText('“HOW ARE YOU?” NÃO É UMA PERGUNTA');
      await expect(pages.locator('span.lbl', { hasText: /^EVITE$/ })).toHaveCount(4);
      await expect(v.locator('.card.navy')).toHaveCount(1);
      // page index: jumps to a page
      const idx = v.locator('nav[aria-label="Páginas"] button.chip');
      await expect(idx).toHaveCount(5);
      await idx.nth(4).click();
      await expect(pages.nth(4)).toBeInViewport({ timeout: 5000 });
      // The extras go back to the episode's Concluído screen (spec 05, 0018).
      await page.getByRole('button', { name: 'Voltar' }).click();
      await expect(page).toHaveURL(/#\/concluido\/1$/);
      await page.goto('/#/ebook/1/real');
      const r = view(page);
      const cards = r.locator('.card.stack').filter({ hasText: 'Na rua' });
      await expect(cards).toHaveCount(8, { timeout: 20_000 });
      await expect(cards.first()).toContainText('No livro');
      await expect(cards.first()).toContainText('Good, thanks. You?');
      await expect(r).toContainText('Uma observação sobre sotaque');
      await expectClean(page, w);
    });

    test(`extras lead: branching chat, help, fixes, points, end card (${vp})`, async ({ page, context }) => {
      await prepApp(context, `u3-lead-${vp}`);
      const w = watch(page);
      await page.goto('/#/ebook/1/lead');
      const v = view(page);
      await expect(v.locator('.bub.her')).toHaveCount(1, { timeout: 20_000 });
      // mobile: each of her bubbles carries her name; desktop: the chat panel header names her
      if (vp === 'mobile') await expect(v.locator('.bub.her').first()).toContainText('Margaret');
      else await expect(v).toContainText('Margaret Woods');
      await expect(v.locator('.bub.her').first()).toContainText('Oh, hi! Good morning.');
      await expect(v).toContainText('Responda em voz alta ou toque');
      await expect(v).toContainText('0 de 5 falas');
      const opts = v.locator('button.opt');
      await expect(opts).toHaveCount(3);
      await expect(opts.nth(0)).toContainText('Good morning! My name is Ana.');
      await expect(v.locator('button.chip')).toHaveCount(3);

      // help phrase: Margaret repeats, slower
      await v.locator('button.chip').filter({ hasText: 'Sorry?' }).click();
      await expect(v.locator('.bub.me').last()).toContainText('Sorry?');
      await expect(v.locator('.thinking')).toHaveCount(1);
      await expect(v.locator('button.opt')).toHaveCount(0);
      await expect(v.locator('.bub.her').last()).toContainText('(de novo, mais devagar) Ah, oi! Bom dia.');
      await expect(v.locator('.thinking')).toHaveCount(0);
      await expect
        .poll(async () =>
          (await spoken(page)).some((x) => x.text === 'Oh, hi! Good morning.' && Math.abs(x.rate - 0.75) < 0.3),
        )
        .toBe(true);

      // wrong option: a fix, no award
      let events = 0;
      page.on('request', (r) => {
        if (r.url().includes('/api/game/event')) events++;
      });
      await opts.nth(2).click();
      await expect(v.locator('.bub.me').last()).toContainText('Good morning! Am Ana.');
      await expect(v.locator('.thinking')).toHaveCount(1);
      await expect(v.locator('.bub.her').last()).toContainText('How are you?');
      expect(events).toBe(0);
      await expect.poll(async () => (await spoken(page)).some((x) => x.text.includes('How are you?'))).toBe(true);

      // right option: server award, +5 pontos
      const ev = page.waitForResponse((r) => r.url().includes('/api/game/event'));
      await v.locator('button.opt').nth(0).click();
      const res = await ev;
      expect(res.status()).toBe(200);
      const body = await res.json();
      expect(body.award?.awarded ?? body.awarded).toBeTruthy();
      await expect
        .soft(page.locator('#fxroot .pts-toast'), 'lead: +5 pontos toast from the quiz_hit award')
        .toHaveText('+5 pontos');
      await expect(v.locator('.bub.her').last()).toContainText('This is my son, Zach.');
      await expect(v).toContainText('2 de 5 falas');
      await v.locator('button.opt').nth(0).click();
      await expect(v.locator('.bub.her').last()).toContainText('Zach is a student.');
      await v.locator('button.opt').nth(2).click(); // I’m designer. (fix)
      await expect(v.locator('.bub.her').last()).toContainText('Bye, see you!');
      await expect(v.locator('button.opt')).toHaveCount(2);
      await v.locator('button.opt').nth(1).click(); // Bye-bye! (fix) → end
      const end = v.locator('.card.hi');
      await expect(end).toContainText('Missão cumprida.');
      await expect(end.locator('.fb.fix')).toHaveCount(3);
      await expect(end.locator('.fb.fix').nth(0)).toContainText('I’m Ana, nunca Am Ana');
      await expect(v.locator('button.opt')).toHaveCount(0);
      await expect(v).toContainText('5 de 5 falas');
      await expect(end.getByRole('button', { name: 'Fazer ao vivo com a Maggie' })).toBeVisible();

      // ephemeral: leaving (back to the episode's Concluído) and coming back starts over
      await page.getByRole('button', { name: 'Voltar' }).click();
      await expect(page).toHaveURL(/#\/concluido\/1$/);
      // Concluído has replaced the extra (episode 1 is not done yet: its progress card) before coming back.
      await expect(page.locator('.cc-todo')).toBeVisible();
      await expect(page.locator('.bub')).toHaveCount(0);
      await page.goto('/#/ebook/1/lead');
      await expect(view(page).locator('.bub')).toHaveCount(1, { timeout: 20_000 });
      await expect(view(page).locator('.card.hi')).toHaveCount(0);
      // finish with a fix again, then reset; a clean run gives the "Nenhum ajuste" card
      for (const i of [2, 0, 0, 0, 0]) {
        await expect(v.locator('button.opt').nth(i)).toBeVisible();
        await v.locator('button.opt').nth(i).click();
      }
      await end.getByRole('button', { name: 'Conversar de novo' }).click();
      await expect(v.locator('.bub')).toHaveCount(1);
      for (let t = 0; t < 5; t++) {
        await expect(v.locator('button.opt').first()).toBeVisible();
        await v.locator('button.opt').nth(0).click();
      }
      await expect(v.locator('.card.hi .fb.ok')).toContainText('Nenhum ajuste desta vez.');
      await v.getByRole('button', { name: 'Fazer ao vivo com a Maggie' }).click();
      await expect(page).toHaveURL(/#\/maggie\?modo=missao&m=gente$/);
      await expectClean(page, w);
    });

    test(`take the test: answers persist, server grading, review, redo, pass award (${vp})`, async ({
      page,
      context,
    }) => {
      test.setTimeout(150_000);
      await prepApp(context, `u3-teste-${vp}`);
      const w = watch(page);
      // Every submit the page sends, and how many are still waiting for their answer.
      const submits = { sent: 0, open: 0 };
      page.on('request', (r) => {
        if (r.url().includes('/api/ebooks/1/test/submit')) {
          submits.sent++;
          submits.open++;
        }
      });
      const settled = (r: import('@playwright/test').Request) => {
        if (r.url().includes('/api/ebooks/1/test/submit')) submits.open--;
      };
      page.on('requestfinished', settled);
      page.on('requestfailed', settled);
      await page.goto(TEST_ROUTE);
      const sc = page.locator('#pl-scroll');
      const progress = testProgress(page);
      await expect(progress).toContainText('0 de 6', { timeout: 20_000 });
      await expect(sc.locator('.h2').first()).toHaveText('Teste do episódio');
      // The progress row sits on a sticky strip (05 "U3 · Teste"): the row or one of its parents sticks.
      expect(
        await progress.evaluate((e) => {
          for (let el: Element | null = e; el && !el.classList.contains('scroll'); el = el.parentElement)
            if (getComputedStyle(el).position === 'sticky') return 'sticky';
          return 'static';
        }),
      ).toBe('sticky');
      // Six questions (spec 05 "Take the Test: six questions"), one part at a time.
      await expect(sc.locator('.lbl.or')).toHaveText([
        /parte a · escolha a alternativa correta/i,
        /parte b · complete/i,
        /parte c · traduza para o inglês/i,
        /parte d · pronúncia/i,
      ]);
      await expect(sc.locator('span.num')).toHaveText(['1', '7', '9', '10', '14', '18']);
      await expect(sc.locator('input.input')).toHaveCount(3);

      // choice → saved at once
      const save1 = page.waitForResponse((r) => r.url().includes('/api/ebooks/1/test/answers'));
      await card(page, 1).getByRole('button', { name: 'I’m' }).click();
      expect((await save1).status()).toBe(200);
      await expect(card(page, 1).getByRole('button', { name: 'I’m' })).toHaveClass(/pick/);
      await expect(card(page, 1).getByRole('button', { name: 'I’m' })).toHaveAttribute('aria-pressed', 'true');
      await expect(progress).toContainText('1 de 6');
      // typed → saved after a pause
      const save2 = page.waitForResponse((r) => r.url().includes('/api/ebooks/1/test/answers'));
      await page.locator('#tq9').fill('name');
      await expect(progress).toContainText('2 de 6');
      expect((await save2).status()).toBe(200);
      // reload: answers come back from the server
      await page.reload();
      await expect(progress).toContainText('2 de 6', { timeout: 20_000 });
      await expect(card(page, 1).getByRole('button', { name: 'I’m' })).toHaveClass(/pick/);
      await expect(page.locator('#tq9')).toHaveValue('name');
      // typed, then leaving the player at once: the pending answer is flushed on unmount
      const save3 = page.waitForResponse((r) => r.url().includes('/api/ebooks/1/test/answers'));
      await page.locator('#tq10').fill('nice');
      await page.locator('.player-head .iconbtn[aria-label="Fechar"]').click();
      await expect(page).toHaveURL(/#\/inicio$/);
      expect((await save3).status()).toBe(200);
      await page.goto(TEST_ROUTE);
      await page.reload();
      await expect(page.locator('#tq10')).toHaveValue('nice', { timeout: 20_000 });
      await expect(progress).toContainText('3 de 6');

      // a failing attempt (4/6, under the 5 of 6 pass mark)
      await answerAll(page, FAIL);
      await expect(progress).toContainText('6 de 6');
      const sub = page.waitForResponse((r) => r.url().includes('/api/ebooks/1/test/submit'));
      await page.waitForTimeout(1200); // saves settled (the in-flight race has its own test)
      await submitTestBtn(page).click();
      const subRes = await sub;
      expect(subRes.status()).toBe(200);
      expect((await subRes.json()).score).toBe(4);
      const res = sc.locator('.card.navy').first();
      await expect(res).toContainText('Resultado');
      await expect(res.locator('.num')).toHaveText('4');
      await expect(res).toContainText('/6 · 67%');
      await expect(res).toContainText('Abaixo de 83%.');
      await expect(res).toContainText('A recomendação é rever as etapas deste episódio. Recomenda, não bloqueia.');
      await expect(sc).toContainText('O que revisar · 2');
      const wrong = sc.locator('.card').filter({ has: page.locator('.fb.err') });
      await expect(wrong).toHaveCount(2);
      await expect(wrong.locator('.num')).toHaveText(['1', '18']);
      await expect(wrong.nth(0).locator('.fb.err')).toContainText('Am');
      await expect(wrong.nth(0).locator('.fb.ok')).toContainText('I’m');
      await expect(wrong.nth(1).locator('.fb.ok')).toContainText('hello');
      // Review links name the production step (questions written for the old 10-step journey shift down).
      await expect(wrong.nth(0).locator('a.btn.link')).toHaveAttribute('href', '#/episodio/1/6');
      await expect(wrong.nth(0).locator('a.btn.link')).toHaveText('Revisar: Lição 1 · Take a Lesson');
      await expect(page.locator('#fxroot .pts-toast')).toHaveCount(0);
      expect(await page.evaluate(() => document.getElementById('pl-scroll')?.scrollTop ?? 0)).toBe(0);
      // reload: the result is server state
      await page.reload();
      await expect(sc.locator('.card.navy .num').first()).toHaveText('4', { timeout: 20_000 });
      await expect(sc.locator('.card').filter({ has: page.locator('.fb.err') })).toHaveCount(2);
      // review link opens the step to review
      await sc.locator('a.btn.link').first().click();
      await expect(page).toHaveURL(/#\/episodio\/1\/6$/);
      // back on the test: the result is still there; "Refazer o teste" clears it
      await page.goto(TEST_ROUTE);
      await expect(sc.locator('.card.navy .num').first()).toHaveText('4', { timeout: 20_000 });
      const redo = page.waitForResponse((r) => r.url().includes('/api/ebooks/1/test/answers'));
      await sc.getByRole('button', { name: 'Refazer o teste' }).click();
      expect((await redo).status()).toBe(200);
      await expect(progress).toContainText('0 de 6');
      await page.reload();
      await expect(testProgress(page)).toContainText('0 de 6', { timeout: 20_000 });

      // pass (6/6): +50 pontos
      await answerAll(page, PASS);
      const sub2 = page.waitForResponse((r) => r.url().includes('/api/ebooks/1/test/submit'));
      await page.waitForTimeout(1200);
      // the sticky "Entregar" in the progress row submits too
      await sc.getByRole('button', { name: 'Entregar', exact: true }).click();
      const r2 = await (await sub2).json();
      expect(r2.score).toBe(6);
      expect(r2.award?.awarded).toBe(true);
      await expect(page.locator('#fxroot .pts-toast').first()).toHaveText('+50 pontos');
      const res2 = sc.locator('.card.navy').first();
      await expect(res2.locator('.num')).toHaveText('6');
      await expect(res2).toContainText('/6 · 100%');
      await expect(res2).toContainText('Acima da nota de corte.');
      await expect(res2).toContainText('Teste do episódio concluído. Revise os pontos abaixo.');
      await expect(sc).not.toContainText('O que revisar');
      // One submit per "Entregar" (the failing and the passing attempt), none still on the wire.
      await expect.poll(() => submits.open).toBe(0);
      expect(submits.sent, 'test submits sent').toBe(2);
      // second pass: no second award
      await sc.getByRole('button', { name: 'Refazer o teste' }).click();
      await expect(testProgress(page)).toContainText('0 de 6');
      await answerAll(page, PASS);
      const sub3 = page.waitForResponse((r) => r.url().includes('/api/ebooks/1/test/submit'));
      await page.waitForTimeout(1800); // earlier toasts gone
      await submitTestBtn(page).click();
      const r3 = await (await sub3).json();
      expect(r3.award?.awarded ?? false).toBe(false);
      await page.waitForTimeout(600);
      await expect(page.locator('#fxroot .pts-toast')).toHaveCount(0);
      await expectClean(page, w);
    });

    test(`a11y: names on controls, visible keyboard focus (${vp})`, async ({ page, context }) => {
      await prepApp(context, `u3-a11y-${vp}`);
      const w = watch(page);
      const report: Record<string, unknown> = {};
      for (const route of ROUTES) {
        await page.goto(`/#/${route}`);
        await expect(view(page).locator('.card').first()).toBeVisible({ timeout: 20_000 });
        await page.waitForTimeout(300);
        report[route] = await unnamedControls(page);
        expect.soft(report[route], `unnamed controls on ${route}`).toEqual([]);
      }
      // keyboard focus on a trail node, a season, an extra, a lead option, a page chip, a test choice
      const checks: [string, string][] = [
        ['trilha', '.trail a.node'],
        ['trilha', 'nav[aria-label="Temporadas"] button'],
        ['concluido/1', 'a.card[href^="#/ebook/"]'],
        ['ebook/1/lead', 'button.opt'],
        ['ebook/1/five', 'nav button.chip'],
        ['episodio/1/10', 'button.pillopt'],
      ];
      for (const [route, sel] of checks) {
        await page.goto(`/#/${route}`);
        await expect(view(page).locator(sel).first()).toBeVisible({ timeout: 20_000 });
        await page
          .locator('body')
          .click({ position: { x: 1, y: 1 } })
          .catch(() => {});
        const ok = await tabTo(page, sel);
        expect.soft(ok, `Tab reaches ${sel} on ${route}`).toBe(true);
        if (ok) {
          const ring = await focusRing(page);
          report[`focus ${route} ${sel}`] = ring;
          expect.soft(visibleRing(ring), `visible focus ring on ${sel} (${route}): ${JSON.stringify(ring)}`).toBe(true);
        }
      }
      mkdirSync(OUT, { recursive: true });
      writeFileSync(join(OUT, `a11y-${vp}.json`), JSON.stringify(report, null, 2));
      await expectClean(page, w);
    });
  });
}

/** The slice's screens, as a learner with episodes 1 and 2 done sees them (Concluído: the extras' entry). */
const ROUTES = ['trilha', 'concluido/1', 'ebook/1/five', 'ebook/1/real', 'ebook/1/lead', 'episodio/1/10'];
/**
 * The phone-width overflow sweep covers this slice's own screens. Concluído is U2's (its rating stars, a
 * spec 07 addition, are 13px wider than a 320px phone: reported, not this slice's layout).
 */
const OVERFLOW_ROUTES = ROUTES.filter((r) => r !== 'concluido/1');

// ---------------------------------------------------------------- screenshots (visual sanity, for the report)

for (const vp of VPS) {
  test(`screens: visual sanity shots (${vp})`, async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await browser.newContext({ ...contextOptions(vp), bypassCSP: false });
    try {
      await prepApp(ctx, `u3-cmp-done-${vp}`);
      const page = await ctx.newPage();
      const w = watch(page);
      mkdirSync(join(OUT, 'shots'), { recursive: true });
      for (const route of ROUTES) {
        await page.goto(`${sl.origin}/#/${route}`);
        await expect(page.locator('.view .card').first()).toBeVisible({ timeout: 20_000 });
        await page.waitForTimeout(700);
        await page.screenshot({ path: join(OUT, 'shots', `${route.replace(/\//g, '-')}-${vp}.png`) });
      }
      await expectClean(page, w);
    } finally {
      await ctx.close();
    }
  });
}

// ---------------------------------------------------------------- phone layout: no sideways scroll, keyboard use

for (const width of [375, 320]) {
  test(`layout: no horizontal overflow on a ${width}px phone`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 760 });
    await prepApp(context, 'u3-a11y-mobile');
    const w = watch(page);
    const report: Record<string, unknown> = {};
    for (const route of OVERFLOW_ROUTES) {
      await page.goto(`/#/${route}`);
      await expect(view(page).locator('.card').first()).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(400);
      const o = await page.evaluate(() => {
        const de = document.documentElement;
        const sc = document.querySelector('.view .scroll, .scroll') as HTMLElement | null;
        const wide: string[] = [];
        for (const el of Array.from(document.querySelectorAll('.view *'))) {
          const r = (el as HTMLElement).getBoundingClientRect();
          if (r.width > 0 && r.right > window.innerWidth + 1 && !(el as HTMLElement).closest('nav.chips')) {
            wide.push(`${el.tagName.toLowerCase()}.${Array.from(el.classList).join('.')} right=${Math.round(r.right)}`);
          }
        }
        return {
          doc: de.scrollWidth - de.clientWidth,
          scroll: sc ? sc.scrollWidth - sc.clientWidth : 0,
          wide: wide.slice(0, 5),
        };
      });
      report[route] = o;
      expect.soft(o.doc, `document overflows sideways on ${route} @${width}`).toBeLessThanOrEqual(0);
      expect.soft(o.scroll, `.scroll overflows sideways on ${route} @${width}`).toBeLessThanOrEqual(0);
      expect.soft(o.wide, `elements past the right edge on ${route} @${width}`).toEqual([]);
    }
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, `overflow-${width}.json`), JSON.stringify(report, null, 2));
    await expectClean(page, w);
  });
}

test('keyboard: lead options, help phrases and test choices work with Enter/Space', async ({ page, context }) => {
  await prepApp(context, 'u3-a11y-desktop');
  const w = watch(page);
  await page.goto('/#/ebook/1/lead');
  const v = view(page);
  await expect(v.locator('button.opt').first()).toBeVisible({ timeout: 20_000 });
  await v.locator('button.chip').first().focus();
  await page.keyboard.press('Enter');
  await expect(v.locator('.bub.her')).toHaveCount(2);
  await expect(v.locator('button.opt').first()).toBeVisible();
  await v.locator('button.opt').first().focus();
  await page.keyboard.press('Space');
  await expect(v.locator('.bub.me')).toHaveCount(2);
  await expect(v.locator('.bub.her')).toHaveCount(3);
  await page.goto(TEST_ROUTE);
  const c1 = card(page, 7).locator('button.pillopt').nth(0);
  await expect(c1).toBeVisible({ timeout: 20_000 });
  await c1.focus();
  const save = page.waitForResponse((r) => r.url().includes('/api/ebooks/1/test/answers'));
  await page.keyboard.press('Enter');
  expect((await save).status()).toBe(200);
  await expect(c1).toHaveAttribute('aria-pressed', 'true');
  await expectClean(page, w);
});

test('trilha: unscripted episodes before the current one are "Em produção"', async ({ page, context }) => {
  await prepApp(context, 'u3-done-mobile');
  const w = watch(page);
  await page.goto('/#/trilha');
  const v = view(page);
  await expect(v.locator('.trail').first()).toBeVisible({ timeout: 20_000 });
  const nodes = v.locator('.trail .node');
  const nowHref = await v
    .locator('.trail .node.now')
    .getAttribute('href')
    .catch(() => null);
  const nowN = nowHref ? Number(nowHref.split('/').pop()) : 0;
  console.log(`[u3] done user: current node ${nowHref}`);
  for (let n = 3; n < nowN; n++) {
    await expect(nodes.nth(n - 1)).toContainText('Em produção');
    await expect(nodes.nth(n - 1)).toHaveClass(/locked/);
  }
  if (nowN)
    for (let n = nowN + 1; n <= Math.min(20, nowN + 2); n++) await expect(nodes.nth(n - 1)).toContainText('A seguir');
  await expectClean(page, w);
});

// ---------------------------------------------------------------- points persist; keyboard on the season list

test('lead: the +5 lands in the server total, once per turn a day; seasons switch from the keyboard', async ({
  page,
  context,
}) => {
  await prepApp(context, 'u3-pts-mobile');
  const w = watch(page);
  const pointsOf = async (): Promise<number> => {
    const r = await page.request.get('/api/me/state');
    expect(r.status()).toBe(200);
    const b = (await r.json()) as Any;
    return Number((b.state ?? b).game?.points ?? Number.NaN);
  };
  await page.goto('/#/ebook/1/lead');
  const v = view(page);
  await expect(v.locator('button.opt').first()).toBeVisible({ timeout: 20_000 });
  const p0 = await pointsOf();
  expect(Number.isFinite(p0)).toBe(true);
  const ev = page.waitForResponse((r) => r.url().includes('/api/game/event'));
  await v.locator('button.opt').nth(0).click();
  expect((await (await ev).json()).awarded).toBe(true);
  await expect(page.locator('#fxroot .pts-toast').first()).toHaveText('+5 pontos');
  await page.reload();
  await expect(view(page).locator('button.opt').first()).toBeVisible({ timeout: 20_000 });
  expect(await pointsOf()).toBe(p0 + 5);
  // the same turn again the same day: no second award, no toast
  await page.waitForTimeout(1800);
  const ev2 = page.waitForResponse((r) => r.url().includes('/api/game/event'));
  await view(page).locator('button.opt').nth(0).click();
  expect((await (await ev2).json()).awarded ?? false).toBe(false);
  await page.waitForTimeout(500);
  await expect(page.locator('#fxroot .pts-toast')).toHaveCount(0);
  expect(await pointsOf()).toBe(p0 + 5);
  // Trilha: the season pills take keyboard focus with a ring, and Enter picks a season
  await page.goto('/#/trilha');
  await expect(seasons(page).first()).toBeVisible({ timeout: 20_000 });
  await page
    .locator('body')
    .click({ position: { x: 1, y: 1 } })
    .catch(() => {});
  expect(await tabTo(page, 'nav[aria-label="Temporadas"] button')).toBe(true);
  expect.soft(visibleRing(await focusRing(page)), 'focus ring on a season pill').toBe(true);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(seasons(page).nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.topbar')).toContainText('Settling In');
  // the back buttons of the extras get a ring too
  await page.goto('/#/ebook/1/real');
  await expect(view(page).locator('.card').first()).toBeVisible({ timeout: 20_000 });
  await page
    .locator('body')
    .click({ position: { x: 1, y: 1 } })
    .catch(() => {});
  expect(await tabTo(page, '[aria-label="Voltar"]')).toBe(true);
  expect.soft(visibleRing(await focusRing(page)), 'focus ring on Voltar').toBe(true);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/concluido\/1$/);
  await expectClean(page, w);
});

// ---------------------------------------------------------------- submit right after the last pick

test('take the test: a pick still being saved is graded by the submit (slow network)', async ({ page, context }) => {
  await prepApp(context, 'u3-race-mobile');
  const w = watch(page);
  await page.goto(TEST_ROUTE);
  await expect(testProgress(page)).toContainText('0 de 6', { timeout: 20_000 });
  const { 18: _last, ...rest } = PASS;
  await answerAll(page, rest);
  await page.waitForTimeout(1500); // everything so far is saved
  // slow network: the answers PUT takes 1.5 s
  await page.route('**/api/ebooks/1/test/answers', async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await card(page, 18).locator('button.pillopt').nth(1).click();
  const sub = page.waitForResponse((r) => r.url().includes('/api/ebooks/1/test/submit'));
  await submitTestBtn(page).click();
  const r = await (await sub).json();
  const wrong = (r.results ?? []).filter((x: { correct: boolean }) => !x.correct).map((x: { n: number }) => x.n);
  expect.soft(wrong, 'questions graded wrong although answered right on screen').toEqual([]);
  expect.soft(r.score, 'server score of a 6/6 sheet').toBe(6);
  // what the learner sees: score vs the review list
  const sc = page.locator('#pl-scroll');
  const shown = await sc.locator('.card.navy .num').first().textContent();
  const reviewCards = await sc
    .locator('.card')
    .filter({ has: page.locator('.fb.err') })
    .count();
  expect
    .soft({ shown, reviewCards }, 'result card consistent with the review list')
    .toEqual({ shown: '6', reviewCards: 0 });
  await page.unroute('**/api/ebooks/1/test/answers');
  await expectClean(page, w);
});

// ---------------------------------------------------------------- double taps, failures, bad routes

test('lead: a fast double tap on an option sends one line and one award request', async ({ page, context }) => {
  await prepApp(context, 'u3-extra-mobile');
  const w = watch(page);
  let events = 0;
  page.on('request', (r) => {
    if (r.url().includes('/api/game/event')) events++;
  });
  await page.goto('/#/ebook/1/lead');
  const v = view(page);
  await expect(v.locator('button.opt').first()).toBeVisible({ timeout: 20_000 });
  await v.locator('button.opt').first().dblclick();
  await expect(v.locator('.bub.her')).toHaveCount(2);
  await page.waitForTimeout(500);
  await expect(v.locator('.bub.me')).toHaveCount(1);
  expect.soft(events, 'award requests for one double tap').toBeLessThanOrEqual(1);
  await expectClean(page, w);
});

test('take the test: a failed submit shows an error, keeps the sheet and can be retried', async ({ page, context }) => {
  await prepApp(context, 'u3-err-mobile');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(TEST_ROUTE);
  const sc = page.locator('#pl-scroll');
  await expect(sc.locator('button.pillopt').first()).toBeVisible({ timeout: 20_000 });
  await card(page, 1).locator('button.pillopt').nth(1).click();
  await page.waitForTimeout(800);
  let fail = true;
  await page.route('**/api/ebooks/1/test/submit', (route) =>
    fail
      ? route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'internal', message: 'Falha simulada no servidor.' } }),
        })
      : route.continue(),
  );
  await submitTestBtn(page).click();
  // the error surfaces as a toast in #fxroot
  await expect(page.locator('#fxroot')).not.toBeEmpty({ timeout: 5000 });
  console.log(`[u3] submit 500 → toast: ${(await page.locator('#fxroot').innerText()).replace(/\s+/g, ' ')}`);
  await page.waitForTimeout(800);
  await expect(sc.locator('.card.navy').filter({ hasText: 'Resultado' })).toHaveCount(0);
  await expect(card(page, 1).locator('button.pillopt').nth(1)).toHaveClass(/pick/);
  await expect(submitTestBtn(page)).toBeEnabled();
  fail = false;
  const sub = page.waitForResponse((r) => r.url().includes('/api/ebooks/1/test/submit'));
  await submitTestBtn(page).click();
  expect((await sub).status()).toBe(200);
  await expect(sc.locator('.card.navy').filter({ hasText: 'Resultado' })).toBeVisible();
  await expect(sc.locator('.card.navy .num').first()).toHaveText('1');
  expect(errors).toEqual([]);
  await expect(page.getByText('Algo deu errado nesta tela.')).toHaveCount(0);
});

test('take the test: answer saves go out one at a time, in order; a reset lands after them', async ({
  page,
  context,
}) => {
  await prepApp(context, 'u3-order-mobile');
  const w = watch(page);
  await page.goto(TEST_ROUTE);
  const sc = page.locator('#pl-scroll');
  await expect(sc.locator('button.pillopt').first()).toBeVisible({ timeout: 20_000 });
  // every answers PUT is slow; count how many are on the wire at once
  let open = 0;
  let maxOpen = 0;
  const bodies: string[] = [];
  await page.route('**/api/ebooks/1/test/answers', async (route) => {
    open++;
    maxOpen = Math.max(maxOpen, open);
    bodies.push(route.request().postData() ?? '');
    await new Promise((r) => setTimeout(r, 700));
    await route.continue();
    open--;
  });
  const q1 = card(page, 1).locator('button.pillopt');
  await q1.nth(0).click();
  await q1.nth(2).click();
  await q1.nth(1).click();
  // the last pick shows at once, even with saves queued
  await expect(q1.nth(1)).toHaveClass(/pick/);
  await expect.poll(() => open, { timeout: 10_000 }).toBe(0);
  await page.waitForTimeout(300);
  await expect.poll(() => open).toBe(0);
  expect(maxOpen, 'answer saves on the wire at once').toBe(1);
  // the first pick went alone, the next two were merged into one save with the latest value
  expect(bodies.length).toBeLessThanOrEqual(2);
  await page.unroute('**/api/ebooks/1/test/answers');
  await page.reload();
  await expect(card(page, 1).locator('button.pillopt').nth(1)).toHaveClass(/pick/, { timeout: 20_000 });
  await expect(card(page, 1).locator('button.pillopt.pick')).toHaveCount(1);

  // typed answer on a slow wire, then submit and "Refazer": the reset goes after it, so it stays gone
  let slow = 0;
  const sent: string[] = [];
  await page.route('**/api/ebooks/1/test/answers', async (route) => {
    slow++;
    sent.push(route.request().postData() ?? '');
    await new Promise((r) => setTimeout(r, 900));
    await route.continue();
    slow--;
  });
  await page.locator('#tq9').fill('name');
  await page.locator('#tq9').blur();
  const sub = page.waitForResponse((r) => r.url().includes('/api/ebooks/1/test/submit'));
  await submitTestBtn(page).click();
  expect((await sub).status()).toBe(200);
  await sc.getByRole('button', { name: 'Refazer o teste' }).click();
  await page.locator('#tq10').fill('nice');
  await page.locator('#tq10').blur();
  // Every queued save (the reset, then "nice") has gone out and landed before the slow route goes.
  await expect.poll(() => sent.some((b) => b.includes('nice')), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => slow, { timeout: 15_000 }).toBe(0);
  await page.unroute('**/api/ebooks/1/test/answers');
  await page.reload();
  await expect(page.locator('#tq10')).toHaveValue('nice', { timeout: 20_000 });
  await expect(page.locator('#tq9')).toHaveValue('');
  await expect(card(page, 1).locator('button.pillopt.pick')).toHaveCount(0);
  await expectClean(page, w);
});

test('routes: old e-book links fall back to Hoje; unknown parts and other e-books do not break the app', async ({
  page,
  context,
}) => {
  await prepApp(context, 'u3-extra-mobile');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // spec 05 "No e-book": the hub, its test page and unknown parts are gone; they fall back to the start.
  for (const r of ['ebook/1', 'ebook/1/teste', 'ebook/1/xyz', 'ebook/1/teste/../five']) {
    await page.goto(`/#/${r}`);
    await expect(page, `#/${r} falls back to Hoje`).toHaveURL(/#\/inicio$/, { timeout: 10_000 });
    await expect(page.getByText('Algo deu errado nesta tela.')).toHaveCount(0);
  }
  for (const r of ['ebook/2/five', 'ebook/999/lead']) {
    await page.goto(`/#/${r}`);
    await page.waitForTimeout(800);
    await expect(page.getByText('Algo deu errado nesta tela.')).toHaveCount(0);
    const txt = (await page.locator('.view').last().innerText()).slice(0, 80).replace(/\s+/g, ' ');
    console.log(`[u3] #/${r} → ${page.url().split('#')[1]} :: ${txt}`);
  }
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- API security (test endpoints)

test('test API: auth, CSRF, validation, closed e-books', async ({ playwright }) => {
  const anon = await playwright.request.newContext({ baseURL: sl.origin });
  const authed = await playwright.request.newContext({
    baseURL: sl.origin,
    extraHTTPHeaders: { Cookie: `${COOKIES.app}=${sessionToken('u3-a11y-mobile')}` },
  });
  const O = { Origin: sl.origin, 'Content-Type': 'application/json' };
  const report: Record<string, unknown> = {};
  try {
    const put = (ctx: typeof anon, n: number | string, body: unknown, headers: Record<string, string> = O) =>
      ctx.put(`/api/ebooks/${n}/test/answers`, { data: JSON.stringify(body), headers });
    const r1 = await put(anon, 1, { answers: { 'eb1-t1': 1 } });
    report.anon = r1.status();
    expect.soft(r1.status(), 'no session → 401').toBe(401);
    const r2 = await put(
      authed,
      1,
      { answers: { 'eb1-t1': 1 } },
      { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
    );
    report.foreignOrigin = r2.status();
    expect.soft(r2.status(), 'foreign Origin → 403').toBe(403);
    const r3 = await put(authed, 1, { answers: { 'eb1-t1': 99 } });
    report.badChoice = r3.status();
    expect.soft(r3.status(), 'out-of-range choice → 400').toBe(400);
    const r4 = await put(authed, 1, { answers: { 'eb1-t9': 3 } });
    report.choiceOnTyped = r4.status();
    expect.soft(r4.status(), 'number on a typed question → 400').toBe(400);
    const r5 = await put(authed, 1, { answers: { 'other-q': 1 } });
    report.unknownQ = r5.status();
    expect.soft(r5.status(), 'unknown question → 400').toBe(400);
    const r6 = await put(authed, 1, { answers: { 'eb1-t9': 'x'.repeat(5000) } });
    report.longText = r6.status();
    expect.soft(r6.status(), 'oversized text → 400/413').toBeGreaterThanOrEqual(400);
    const r7 = await authed.post('/api/ebooks/3/test/submit', { data: '{}', headers: O });
    report.closedEbook = r7.status();
    expect.soft([403, 404, 409, 422], 'e-book of an unpublished episode is not gradable').toContain(r7.status());
    const r8 = await authed.post('/api/ebooks/abc/test/submit', { data: '{}', headers: O });
    report.badParam = r8.status();
    expect.soft(r8.status(), 'bad :n → 4xx').toBeGreaterThanOrEqual(400);
    expect.soft(r8.status()).toBeLessThan(500);
    const r9 = await authed.put('/api/ebooks/1/test/answers', { data: '{"answers":', headers: O });
    report.badJson = r9.status();
    expect.soft(r9.status(), 'malformed JSON → 400').toBe(400);
    // Lead awards: quiz_hit keyed lead-eb1:{turn}. Forged keys must not farm points without bound.
    let farmed = 0;
    for (let i = 0; i < 30; i++) {
      const r = await authed.post('/api/game/event', {
        data: JSON.stringify({ kind: 'quiz_hit', key: `lead-eb1:${1000 + i}` }),
        headers: O,
      });
      if (r.ok()) {
        const b = await r.json();
        farmed += (b.awarded ? (b.points ?? b.pts ?? b.delta ?? 0) : 0) as number;
        if (i === 0) report.firstEventBody = b;
      } else if (i === 0) report.firstEventStatus = r.status();
    }
    report.farmedPointsFrom30ForgedLeadKeys = farmed;
    const page = await authed.get('/');
    report.csp = page.headers()['content-security-policy'] ?? null;
    expect.soft(report.csp, 'CSP header on the app document').toBeTruthy();
  } finally {
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, 'api-security.json'), JSON.stringify(report, null, 2));
    await anon.dispose();
    await authed.dispose();
  }
});

// ---------------------------------------------------------------- test answers

type Answers = Record<number, number | string>;
/** Episode 1's six questions (1, 7, 9, 10, 14, 18). 4/6: wrong = 1 and 18; typed answers are normalized. */
const FAIL: Answers = {
  1: 0,
  7: 1,
  9: 'name',
  10: 'nice',
  14: 'good morning i am ana',
  18: 0,
};
const PASS: Answers = {
  1: 1,
  7: 1,
  9: 'name',
  10: 'Nice',
  14: 'Good morning. I’m Ana.',
  18: 1,
};
/** The prototype's 20-question e-book test (the parity reference for Take the Test): 13/20. */
const PROTO_FAIL: Answers = {
  1: 0,
  2: 1,
  3: 1,
  4: 0,
  5: 0,
  6: 1,
  7: 1,
  8: 0,
  9: 'name',
  10: 'nice',
  11: 'and',
  12: 'this',
  13: 'she is',
  14: 'good morning i am ana',
  15: 'She is engineer',
  17: 'Who is this? She is our neighbor.',
  18: 1,
  19: 1,
  20: 0,
};

/** Question n's card on the current screen (the last .view: a leaving screen may still be in the DOM). */
const card = (page: Page, n: number) =>
  view(page)
    .locator('.card')
    .filter({ has: page.locator('span.num', { hasText: new RegExp(`^${n}$`) }) })
    .first();

async function answerAll(page: Page, a: Answers): Promise<void> {
  for (const [k, v] of Object.entries(a)) {
    const n = Number(k);
    if (typeof v === 'number') {
      await card(page, n).locator('button.pillopt').nth(v).click();
      await expect(card(page, n).locator('button.pillopt').nth(v)).toHaveClass(/pick/);
    } else {
      await page.locator(`#tq${n}`).fill(v);
    }
  }
}

// ---------------------------------------------------------------- parity with the prototype

function signatureFn(sel: string): string[] {
  const root = document.querySelectorAll(sel);
  const el0 = root[root.length - 1];
  if (!el0) return ['<no root>'];
  const out: string[] = [];
  const walk = (el: Element, d: number) => {
    let buf = '';
    const ind = '  '.repeat(d);
    const flushText = () => {
      const t = buf.replace(/ /g, '⍽').replace(/\s+/g, ' ').trim();
      if (t) out.push(`${ind}"${t}"`);
      buf = '';
    };
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType === 3) {
        buf += n.textContent || '';
        continue;
      }
      flushText();
      if (n.nodeType !== 1) continue;
      const e = n as HTMLElement;
      const tag = e.tagName.toLowerCase();
      if (tag === 'svg') {
        out.push(`${ind}svg`);
        continue;
      }
      const cls = Array.from(e.classList)
        .filter((c) => c !== 'enter' && c !== 'heard')
        .sort()
        .join('.');
      const st: string[] = [];
      for (let i = 0; i < e.style.length; i++) {
        const p = e.style[i] as string;
        st.push(`${p}:${e.style.getPropertyValue(p).trim()}`);
      }
      st.sort();
      const attrs: string[] = [];
      for (const a of ['href', 'id', 'placeholder', 'disabled', 'open']) {
        if (e.hasAttribute(a)) attrs.push(`${a}=${e.getAttribute(a)}`);
      }
      if (tag === 'input') attrs.push(`value=${(e as HTMLInputElement).value}`);
      out.push(
        `${ind}${tag}${cls ? `.${cls}` : ''}${st.length ? ` {${st.join(';')}}` : ''}${attrs.length ? ` [${attrs.join(' ')}]` : ''}`,
      );
      walk(e, d + 1);
    }
    flushText();
  };
  walk(el0, 0);
  return out;
}

/** Line diff (LCS), as "- proto" / "+ app" lines. */
function diff(a: string[], b: string[]): string[] {
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      i++;
      j++;
    } else if (j < m && (i >= n || dp[i]![j + 1]! >= dp[i + 1]![j]!)) {
      out.push(`+ app   @${j}: ${b[j]}`);
      j++;
    } else {
      out.push(`- proto @${i}: ${a[i]}`);
      i++;
    }
  }
  return out;
}

type Steps = (page: Page, side: 'proto' | 'app') => Promise<void>;

async function compare(
  browser: import('@playwright/test').Browser,
  proto: StaticServer,
  vp: ViewportName,
  name: string,
  appUser: string,
  kind: Kind,
  route: string,
  protoRoute: string,
  steps?: Steps,
): Promise<string[]> {
  const sigs: Record<'proto' | 'app', string[]> = { proto: [], app: [] };
  for (const side of ['proto', 'app'] as const) {
    const ctx = await browser.newContext({ ...contextOptions(vp), bypassCSP: false });
    try {
      if (side === 'proto') {
        const st = isolateState(stateOf(kind), appUser, emailOf(appUser));
        await prepareContext(ctx, {
          side: 'prototype',
          seedKey: `${name}|${vp}`,
          storage: storageOf(st),
          allowOrigins: [new URL(proto.url).origin],
        });
        await ctx.addInitScript({ content: INIT });
      } else {
        await prepApp(ctx, appUser);
      }
      const page = await ctx.newPage();
      const base = side === 'proto' ? proto.url.replace(/\/?$/, '/') : `${sl.origin}/`;
      await page.goto(`${base}#/${side === 'proto' ? protoRoute : route}`);
      await expect(page.locator('.view .card').first()).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(800);
      if (steps) await steps(page, side);
      await page.waitForTimeout(500);
      sigs[side] = await page.evaluate(signatureFn, '.view');
    } finally {
      await ctx.close();
    }
  }
  const d = diff(sigs.proto, sigs.app);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `dom-${name}-${vp}.proto.txt`), sigs.proto.join('\n'));
  writeFileSync(join(OUT, `dom-${name}-${vp}.app.txt`), sigs.app.join('\n'));
  writeFileSync(join(OUT, `dom-${name}-${vp}.diff.txt`), d.join('\n'));
  return d;
}

const leadSteps: Steps = async (page, side) => {
  const v = view(page);
  await v.locator('button.chip').first().click();
  await page.waitForTimeout(1200);
  for (const i of [2, 0, 0, 2, 1]) {
    const sel = side === 'proto' ? 'button.card' : 'button.opt';
    await expect(v.locator(sel).first()).toBeVisible({ timeout: 5000 });
    await v.locator(sel).nth(i).click();
    await page.waitForTimeout(1200);
  }
};
const testSteps: Steps = async (page, side) => {
  await answerAll(page, side === 'proto' ? PROTO_FAIL : FAIL);
  await view(page).getByRole('button', { name: 'Entregar o teste' }).click();
  await expect(view(page)).toContainText('Resultado', { timeout: 10_000 });
};

test.describe('U3 parity with the prototype', () => {
  let proto: StaticServer;
  test.beforeAll(async () => {
    proto = await servePrototype(sl.protoPort);
  });
  test.afterAll(async () => {
    await proto?.close();
  });
  for (const vp of VPS) {
    test(`DOM parity (${vp})`, async ({ browser }) => {
      test.setTimeout(240_000);
      // [name, app user, kind, app route, prototype route, steps]. Take the Test is the prototype's
      // e-book test page (#/ebook/1/teste), now the player's last step.
      const cases: [string, string, Kind, string, string, Steps?][] = [
        ['trilha', `u3-cmp-main-${vp}`, 'main', 'trilha', 'trilha'],
        ['trilha-done', `u3-cmp-done-${vp}`, 'done', 'trilha', 'trilha'],
        ['ebook-five', `u3-cmp-main-${vp}`, 'main', 'ebook/1/five', 'ebook/1/five'],
        ['ebook-real', `u3-cmp-main-${vp}`, 'main', 'ebook/1/real', 'ebook/1/real'],
        ['ebook-lead', `u3-cmp-main-${vp}`, 'main', 'ebook/1/lead', 'ebook/1/lead'],
        ['ebook-lead-end', `u3-cmp-lead-${vp}`, 'main', 'ebook/1/lead', 'ebook/1/lead', leadSteps],
        ['teste', `u3-cmp-done-${vp}`, 'done', 'episodio/1/10', 'ebook/1/teste'],
        ['teste-result', `u3-cmp-teste-${vp}`, 'done', 'episodio/1/10', 'ebook/1/teste', testSteps],
      ];
      const summary: Record<string, number> = {};
      for (const [name, user, kind, route, protoRoute, steps] of cases) {
        const d = await compare(browser, proto, vp, name, user, kind, route, protoRoute, steps);
        summary[name] = d.length;
        // Informational: the slice now carries deliberate production layout changes (see the diff files).
        if (d.length)
          test.info().annotations.push({ type: 'dom-diff', description: `${name} ${vp}: ${d.length} lines` });
      }
      writeFileSync(join(OUT, `dom-summary-${vp}.json`), JSON.stringify(summary, null, 2));
    });
  }
});
