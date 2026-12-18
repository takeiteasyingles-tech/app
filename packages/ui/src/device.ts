// What the device is, for the few places where the size of the window is not enough.

/**
 * A phone, held either way: used by touch, and the short side of its screen is narrow. The screen, not
 * the window: the keyboard shrinks a tablet's window.
 */
export function isPhone(): boolean {
  if (typeof window === 'undefined' || typeof screen === 'undefined') return false;
  const touch = navigator.maxTouchPoints > 0 || window.matchMedia?.('(pointer: coarse)').matches;
  return touch && Math.min(screen.width, screen.height) <= 600;
}
