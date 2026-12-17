// Fullscreen for the YouTube scenes (Take a Look and the Extra video), with the captions kept on top.
// Where the browser lets a page put an element in fullscreen (desktop, Android) that is used, and a
// phone is asked to turn to landscape. iPhone's Safari only lets a <video> go fullscreen, and a
// YouTube iframe's own fullscreen is the native player, without our captions: there the element is
// pinned over the whole page instead (class FAKE), and while the phone is upright the picture is
// turned sideways (tie-ext.css), so the learner turns the phone to watch.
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
    if (!el || document.fullscreenElement === el || el.classList.contains(FAKE_FULLSCREEN)) return;
    if (typeof el.requestFullscreen !== 'function') return pin(el);
    el.requestFullscreen({ navigationUI: 'hide' })
      .then(() => {
        // Phones: a scene is wide, so turn to landscape where the browser lets a page ask for it.
        void orientation()
          ?.lock?.('landscape')
          .catch(() => {});
      })
      .catch(() => {
        if (ref.current === el) pin(el);
      });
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
  api.current = { full, pinned, enter, exit, toggle: () => (full ? exit() : enter()) };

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
