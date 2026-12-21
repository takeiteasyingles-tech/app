// Tells a tab opened before a deploy that a newer admin is live (spec 05 "Admin tab left open across a
// deploy"). The published index.html names the build by its hashed files, so comparing those names with
// the ones this page was loaded with is enough: no build id and no endpoint. It only raises `outdated`;
// the shell offers the reload and staff choose when.
import { signal } from '@preact/signals';

const EVERY_MS = 5 * 60_000;
/** Coming back to the tab fires focus and visibilitychange together, and people switch tabs a lot. */
const MIN_GAP_MS = 30_000;

/** The hashed scripts and styles an index.html loads; '' when it is not a built admin page. */
export function buildOf(html: string): string {
  const files = [...html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)];
  return files.map((m) => m[1]).join(' ');
}

/** The published build is not the one running in this tab. */
export const outdated = signal(false);

let running = '';
let lastCheck = 0;

async function check(): Promise<void> {
  if (document.visibilityState !== 'visible' || Date.now() - lastCheck < MIN_GAP_MS) return;
  lastCheck = Date.now();
  try {
    const res = await fetch('/', { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok) return;
    // An error or sign-in page put in the way names no build: that says nothing about a deploy.
    const live = buildOf(await res.text());
    if (live) outdated.value = live !== running;
  } catch {
    // Offline: the next check answers.
  }
}

/** Call before the first render: lazy screens add their own files to <head> later. */
export function watchVersion(): void {
  running = buildOf(document.head.outerHTML);
  if (!running) return; // vite dev server: nothing hashed to compare
  void check();
  setInterval(() => void check(), EVERY_MS);
  window.addEventListener('focus', () => void check());
  document.addEventListener('visibilitychange', () => void check());
}
