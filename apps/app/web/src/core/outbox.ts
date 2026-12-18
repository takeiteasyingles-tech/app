// Page side of the offline outbox (spec 04 §5). The service worker (web/sw/sw.ts) stores writes that
// fail on the network and carry an Idempotency-Key (the store adds one to every queueable write) and
// replays them later. When a replay lands, the points and progress it earned only exist on the
// server, so the state is pulled again. A new app version waiting to activate is applied at the first
// safe moment (core/appUpdate.ts), never in the middle of a lesson.
import { meApi } from '@tie/shared/contracts/me';
import { call, pendingWrites } from '../api';
import { route } from '../router';
import { set, state } from '../store/state';
import { maySwap, type SwapMoment, sameBuild } from './appUpdate';

let started = false;

/** How often an app left open asks for a new version. */
const CHECK_MS = 30 * 60_000;
/** After a screen opens, how long the writes still on their way are waited for. */
const SETTLE_MS = 3000;

/** The page already is the published version (it came from the network): nothing to reload. */
async function isPublished(): Promise<boolean> {
  try {
    const res = await fetch('/app', { cache: 'no-store', credentials: 'same-origin' });
    const entry = document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? null;
    return res.ok && sameBuild(await res.text(), entry);
  } catch {
    return false;
  }
}

/** Moves the page to a new version: at once if it was just opened, else when nothing is interrupted. */
function startUpdates(checkForUpdate: () => void): (apply: (reload?: boolean) => void) => void {
  let pending: (() => void) | null = null;
  let touchedEver = false;
  let touched = false;
  const swap = (moment: SwapMoment): boolean => {
    if (!pending || !maySwap(moment, route.value.name, pendingWrites())) return false;
    const apply = pending;
    pending = null;
    apply();
    return true;
  };
  const now = () => {
    if (document.visibilityState === 'hidden') swap('hidden');
    else if (!touchedEver) swap('fresh');
    else if (!touched) swap('calm');
  };
  const touch = () => {
    touchedEver = true;
    touched = true;
  };
  for (const type of ['pointerdown', 'keydown'] as const)
    addEventListener(type, touch, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      touched = false;
      checkForUpdate();
    }
    now();
  });
  setInterval(checkForUpdate, CHECK_MS);
  let path = route.value.path;
  route.subscribe((r) => {
    if (r.path === path) return;
    path = r.path;
    const until = Date.now() + SETTLE_MS;
    const tryIt = () => {
      if (!pending || route.value.path !== r.path || swap('calm') || Date.now() > until) return;
      setTimeout(tryIt, 250);
    };
    setTimeout(tryIt, 0);
  });
  return (apply) => {
    void isPublished().then((same) => {
      if (same) return apply(false);
      pending = apply;
      now();
    });
  };
}

/** Re-reads /api/me/state and applies it without touching the load status (no blank screen). */
export async function refreshState(): Promise<void> {
  try {
    const s = await call(meApi.state);
    if (!state.value.user || state.value.user.id !== s.user?.id) return;
    set({ ...s, settings: { ...s.settings, phone: state.value.settings.phone } });
  } catch {
    // Still offline: the next replay or load brings it.
  }
}

/** Registers the service worker (production builds only) and wires the outbox notifications. */
export function startOutbox(): void {
  if (started || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  started = true;
  void import('../../sw/register').then(({ registerServiceWorker, checkForUpdate }) => {
    registerServiceWorker({
      onNeedRefresh: startUpdates(checkForUpdate),
      onOutboxReplayed({ sent }) {
        if (sent > 0) void refreshState();
      },
    });
  });
}

/**
 * After a login: writes the outbox kept while the session was gone (401) go out now. Writes made for
 * another account are refused by the server (409) and dropped.
 */
export function flushAfterLogin(): void {
  if (!started) return;
  void import('../../sw/register').then(({ flushOutbox }) => flushOutbox());
}

/** Logout: per-user caches and pending writes must not outlive the session on a shared device. */
export async function clearOfflineData(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const { clearUserCaches } = await import('../../sw/register');
  await clearUserCaches();
}
