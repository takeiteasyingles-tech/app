// Fullscreen for the YouTube scenes (Take a Look and the Extra video), with the captions kept on top.
// Where the browser lets a page put an element in fullscreen (desktop, Android) that is used, and a
// phone is asked to turn to landscape. iPhone's Safari only lets a <video> go fullscreen, and a
// YouTube iframe's own fullscreen is the native player, without our captions: there the element is
// pinned over the whole page instead (class FAKE), and while the phone is upright the picture is
// turned sideways (tie-ext.css).
//
// useTurnPhone: a phone held upright does not play the scene at all; the screen shows a padlock that
// asks for the phone to be turned (YoutubeFrame's TurnLock).
import { useEffect, useRef, useState } from 'preact/hooks';

/** The element pinned over the page in place of real fullscreen. */
export const FAKE_FULLSCREEN = 'tie-ffull';
/** On <html> while an element is pinned: the page under it does not scroll. */
const FAKE_ON = 'tie-ffull-on';

type Orient = ScreenOrientation & { lock?: (o: string) => Promise<void>; unlock?: () => void };

function orientation(): Orient | null {
  return typeof screen === 'undefined' ? null : ((screen.orientation as Orient | undefined) ?? null);
}

function unlockOrientation(): void {
  try {
    orientation()?.unlock?.();
  } catch {
    // Nothing locked.
  }
}

export interface Fullscreen {
  /** The element is fullscreen (real or pinned). */
  full: boolean;
  /**
   * The element is pinned over the page: the component renders FAKE_FULLSCREEN in its class (a
   * re-render would otherwise drop the class added here).
   */
  pinned: boolean;
  /** Call from a tap: browsers allow real fullscreen only from a user gesture. */
  enter(): void;
  /** Pins the element over the page; needs no tap. A later enter() moves on to real fullscreen. */
  cover(): void;
  exit(): void;
  toggle(): void;
}

/** Fullscreen for the element in `ref`. Leaves it when the component goes away. */
export function useFullscreen(ref: { current: HTMLElement | null }): Fullscreen {
  const [full, setFull] = useState(false);
  const [pinned, setPinned] = useState(false);
  const api = useRef<Fullscreen | null>(null);

  const unpin = (el: HTMLElement | null) => {
    el?.classList.remove(FAKE_FULLSCREEN);
    if (!document.querySelector(`.${FAKE_FULLSCREEN}`)) document.documentElement.classList.remove(FAKE_ON);
  };
  const pin = (el: HTMLElement) => {
    el.classList.add(FAKE_FULLSCREEN);
    document.documentElement.classList.add(FAKE_ON);
    setPinned(true);
    setFull(true);
  };
  const enter = () => {
    const el = ref.current;
    if (!el || document.fullscreenElement === el) return;
    if (typeof el.requestFullscreen !== 'function') return pin(el);
    el.requestFullscreen({ navigationUI: 'hide' })
      .then(() => {
        unpin(el);
        setPinned(false);
        // Phones: a scene is wide, so turn to landscape where the browser lets a page ask for it.
        void orientation()
          ?.lock?.('landscape')
          .catch(() => {});
      })
      .catch(() => {
        if (ref.current === el) pin(el);
      });
  };
  const cover = () => {
    const el = ref.current;
    if (el && document.fullscreenElement !== el) pin(el);
  };
  const exit = () => {
    const el = ref.current;
    if (el && document.fullscreenElement === el) {
      unlockOrientation();
      void document.exitFullscreen().catch(() => {});
    }
    unpin(el);
    setPinned(false);
    setFull(false);
  };
  api.current = { full, pinned, enter, cover, exit, toggle: () => (full ? exit() : enter()) };

  useEffect(() => {
    const el = ref.current;
    const onChange = () => {
      const now = ref.current;
      const real = !!now && document.fullscreenElement === now;
      if (!real && !document.fullscreenElement) unlockOrientation();
      setFull(real || !!now?.classList.contains(FAKE_FULLSCREEN));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && ref.current?.classList.contains(FAKE_FULLSCREEN)) api.current?.exit();
    };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('keydown', onKey);
      if (el && document.fullscreenElement === el) {
        unlockOrientation();
        void document.exitFullscreen().catch(() => {});
      }
      unpin(el);
    };
  }, []);

  return api.current;
}

/** A phone held upright. Tablets (wider) and computers with a narrow window are not one. */
const UPRIGHT = '(orientation: portrait) and (max-width: 600px)';

function touchScreen(): boolean {
  return navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;
}

/** A phone, held either way: its short side is narrow and it is used by touch. */
export function isPhone(): boolean {
  return typeof window !== 'undefined' && Math.min(innerWidth, innerHeight) <= 600 && touchScreen();
}

/**
 * While `need`, the scene in `ref` only plays with the phone sideways. Returns whether the phone must
 * be turned now. Turning it upright calls `onUpright` (pause the video) and leaves fullscreen; turning
 * it sideways with the scene on screen covers the page with it, ready for the tap that starts it.
 */
export function useTurnPhone(
  need: boolean,
  ref: { current: HTMLElement | null },
  fs: Fullscreen,
  onUpright: () => void,
): boolean {
  const [upright, setUpright] = useState(() => isPhone() && matchMedia(UPRIGHT).matches);
  const must = need && upright;
  const now = useRef({ must, fs, onUpright });
  now.current = { must, fs, onUpright };
  useEffect(() => {
    if (!must) return;
    now.current.onUpright();
    now.current.fs.exit();
  }, [must]);
  useEffect(() => {
    const mq = matchMedia(UPRIGHT);
    // The page reflows when the phone turns, so whether the scene was on screen is noted before.
    let seen = false;
    const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(onSeen, { threshold: 0.5 }) : null;
    function onSeen(entries: IntersectionObserverEntry[]) {
      if (mq.matches) seen = !!entries[entries.length - 1]?.isIntersecting;
    }
    if (ref.current) io?.observe(ref.current);
    const onTurn = () => {
      const next = isPhone() && mq.matches;
      if (!next && now.current.must && seen) now.current.fs.cover();
      setUpright(next);
    };
    mq.addEventListener('change', onTurn);
    return () => {
      io?.disconnect();
      mq.removeEventListener('change', onTurn);
    };
  }, [need]);
  return must;
}
