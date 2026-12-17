// Bilingual captions of a YouTube scene (PROD, migration 0026, spec 05 "Scene captions"). Pure: the
// admin Worker cleans what the AI wrote with it, the compiler decides whether captions ship, and the
// player finds the line of the moment.

export const captionFonts = ['Figtree', 'Archivo', 'Arial', 'Verdana', 'Georgia', 'Trebuchet MS'] as const;

export const defaultCaptionStyle = {
  en: { font: 'Figtree', size: 100, weight: 800, color: '#ffffff', shadow: '#000000', strength: 2 },
  pt: { font: 'Figtree', size: 85, weight: 700, color: '#ffdf83', shadow: '#000000', strength: 2 },
  bottom: 16,
} satisfies CaptionStyle;
export type CaptionStyle = import('../content/schema').CaptionStyle;

export interface CaptionLine {
  /** Start, seconds. */
  t: number;
  /** End, seconds (after `t`). */
  end: number;
  en: string;
  pt: string;
  /** Who says it (Extras, migration 0028); the episode captions have none. */
  who?: string;
}

export const CAPTIONS_MAX = 400;
/** The length given to a line whose end makes no sense. */
const DEFAULT_SECONDS = 2.5;
const MAX_SECONDS = 12;

const round = (n: number) => Math.round(n * 10) / 10;

/** Seconds from 12.5, "12.5", "00:12", "01:02.5" or "1:02:03"; null when it is not a time. */
export function captionSeconds(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(',', '.');
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(s)) return null;
  return s.split(':').reduce((acc, part) => acc * 60 + Number(part), 0);
}

const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 300) : '');

/**
 * Lines as an AI wrote them ({start|t, end, en, pt, who?}) as captions in order: lines without a time or
 * English go, ends are repaired, and a line never runs into the next one.
 */
export function cleanCaptions(raw: unknown): CaptionLine[] {
  if (!Array.isArray(raw)) return [];
  const lines: CaptionLine[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r !== 'object') continue;
    const t = captionSeconds(r.t ?? r.start);
    const en = text(r.en);
    if (t === null || !en) continue;
    const end = captionSeconds(r.end);
    const who = text(r.who).slice(0, 60);
    lines.push({
      t,
      end: end !== null && end > t ? Math.min(end, t + MAX_SECONDS) : t + DEFAULT_SECONDS,
      en,
      pt: text(r.pt),
      ...(who ? { who } : {}),
    });
  }
  lines.sort((a, b) => a.t - b.t);
  // The AI answers in whole seconds: lines given the same start share the time up to the next one.
  for (let i = 0; i < lines.length; ) {
    let j = i + 1;
    while (j < lines.length && (lines[j] as CaptionLine).t === (lines[i] as CaptionLine).t) j++;
    const group = lines.slice(i, j);
    const from = (group[0] as CaptionLine).t;
    const until = Math.min(lines[j]?.t ?? Number.POSITIVE_INFINITY, Math.max(...group.map((l) => l.end)));
    if (group.length > 1) {
      const slot = (until - from) / group.length;
      group.forEach((l, k) => {
        l.t = from + slot * k;
        l.end = from + slot * (k + 1);
      });
    }
    i = j;
  }
  return lines.slice(0, CAPTIONS_MAX).map((l, i, all) => {
    const t = round(l.t);
    const next = all[i + 1];
    const end = round(next ? Math.min(l.end, next.t) : l.end);
    return { t, end: end > t ? end : round(t + 0.1), en: l.en, pt: l.pt, ...(l.who ? { who: l.who } : {}) };
  });
}

/** Every line moved by `by` seconds (staff fix a constant delay in one go); nothing goes below zero. */
export function shiftCaptions<T extends { t?: unknown; end?: unknown }>(lines: readonly T[], by: number): T[] {
  const move = (v: unknown) => (typeof v === 'number' ? Math.max(0, round(v + by)) : v);
  return lines.map((l) => ({ ...l, t: move(l.t), end: move(l.end) }));
}

/** The line on screen at `time`, or null between lines. The latest start wins when two overlap. */
export function captionAt(lines: readonly CaptionLine[], time: number): CaptionLine | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i] as CaptionLine;
    if (l.t <= time) return time < l.end ? l : null;
  }
  return null;
}

/** Captions ship only with the video they were made for (null = typed by hand, whatever the video). */
export const captionsMatch = (captionsVideo: string | null | undefined, video: string | null | undefined): boolean =>
  !!video && (!captionsVideo || captionsVideo === video);

/**
 * The cast member an AI meant by `who`: the exact name, else one that matches ignoring case and accents,
 * else a cast name that one of the two contains. The AI's own spelling when nothing matches ('' = unknown).
 */
export function castNameOf(who: string | undefined, cast: readonly string[]): string {
  const key = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const w = key(who ?? '');
  if (!w) return '';
  const names = cast.filter((n) => key(n));
  return (
    names.find((n) => n === who) ??
    names.find((n) => key(n) === w) ??
    names.find((n) => w.split(' ').includes(key(n).split(' ')[0] as string) || key(n).includes(w)) ??
    (who ?? '').trim()
  );
}
