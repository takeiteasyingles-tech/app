// YouTube scene videos (PROD, migration 0020, spec 05 "Scene video from YouTube"): the CMS stores only
// the 11-character video id; the app and the admin preview play it in a privacy-enhanced
// youtube-nocookie.com iframe. Pure, shared by the admin contracts, the compiler and both SPAs.

/** A YouTube video id: 11 characters of [A-Za-z0-9_-]. */
export const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** The only origin the iframe loads from (CSP frame-src, postMessage origin check). */
export const YOUTUBE_EMBED_ORIGIN = 'https://www.youtube-nocookie.com';

const WATCH_HOSTS = new Set(['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com']);
const PATH_KINDS = new Set(['shorts', 'embed', 'live', 'v']);

/**
 * The video id of a YouTube link, or null when it is not one. Accepts a bare id and the links
 * youtube.com/watch?v=…, youtu.be/…, youtube.com/shorts/…, youtube.com/embed/… (and /live/…),
 * with or without https:// and www.
 */
export function youtubeId(raw: string): string | null {
  const s = raw.trim();
  if (YOUTUBE_ID_RE.test(s)) return s;
  if (!s || s.length > 500 || /\s/.test(s)) return null;
  // Runtime-neutral parse (this package has no DOM URL types): [scheme://]host[:port][/path][?query][#hash].
  const m = /^(?:(https?):)?(?:\/\/)?([^/?#:]+)(?::\d+)?([^?#]*)(?:\?([^#]*))?(?:#.*)?$/i.exec(s);
  if (!m || (!m[1] && /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s))) return null;
  const host = (m[2] ?? '').toLowerCase().replace(/^www\./, '');
  const parts = (m[3] ?? '').split('/').filter(Boolean);
  let id: string | undefined;
  if (host === 'youtu.be') id = parts[0];
  else if (WATCH_HOSTS.has(host)) {
    if (parts[0] === 'watch' && parts.length === 1) id = queryParam(m[4] ?? '', 'v');
    else if (parts[0] && PATH_KINDS.has(parts[0])) id = parts[1];
  }
  return id && YOUTUBE_ID_RE.test(id) ? id : null;
}

function queryParam(query: string, name: string): string | undefined {
  for (const pair of query.split('&')) {
    const eq = pair.indexOf('=');
    if (eq > 0 && pair.slice(0, eq) === name) return pair.slice(eq + 1);
  }
  return undefined;
}

/**
 * The privacy-enhanced embed URL of a video id (enablejsapi: the player reports its end by postMessage).
 * `fullscreen: false` hides YouTube's fullscreen button (the caller has its own, with the captions);
 * `controls: false` hides YouTube's control bar (the Extra player drives the video with its own).
 */
export function youtubeEmbedUrl(
  id: string,
  origin?: string,
  opts: { fullscreen?: boolean; controls?: boolean } = {},
): string {
  const q = `rel=0&playsinline=1&modestbranding=1&enablejsapi=1${opts.fullscreen === false ? '&fs=0' : ''}${opts.controls === false ? '&controls=0&iv_load_policy=3' : ''}${origin ? `&origin=${encodeURIComponent(origin)}` : ''}`;
  return `${YOUTUBE_EMBED_ORIGIN}/embed/${encodeURIComponent(id)}?${q}`;
}

/** Thumbnail used as a clean poster before the learner starts the embedded scene. */
export function youtubeThumbnailUrl(id: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;
}

/** The public watch link of a video id (what the admin shows back). */
export function youtubeWatchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
}
