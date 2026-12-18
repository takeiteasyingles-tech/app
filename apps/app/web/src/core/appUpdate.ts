// When an open app may reload into a version published meanwhile (spec 05 "New versions reach the
// phone"). A page opened with a connection is already the published one (web/sw/sw.ts asks the network
// first); this is for a page that was open, or opened from the copy kept on the phone.
import type { RouteName } from '../router';

/**
 * - `fresh`: just opened, the learner has not touched it yet.
 * - `hidden`: the app went to the background.
 * - `calm`: a screen was just opened, or the app just came back and was not touched yet.
 */
export type SwapMoment = 'fresh' | 'hidden' | 'calm';

/** What is on these screens is lost by a reload (a form, a conversation, a test): never in the background. */
const HOLD: ReadonlySet<RouteName> = new Set(['entrar', 'cadastro', 'maggie', 'temporadaTeste']);
/** Lessons and the end-of-episode party: a reload in front of the learner would cut them. */
const LESSON: ReadonlySet<RouteName> = new Set([
  'player',
  'concluido',
  'musica',
  'desafio',
  'extraPlay',
  'episodeExtra',
]);

/** A write still on its way waits in every case: its answer brings points and progress. */
export function maySwap(moment: SwapMoment, route: RouteName, writes: number): boolean {
  if (writes > 0) return false;
  if (moment === 'fresh') return true;
  return !HOLD.has(route) && (moment === 'hidden' || !LESSON.has(route));
}

/** Does this HTML (the published shell) load the same entry script as the page does? */
export const sameBuild = (html: string, entry: string | null): boolean => !!entry && html.includes(`src="${entry}"`);
