// A YouTube video in a privacy-enhanced youtube-nocookie.com iframe (PROD, migration 0020, spec 05
// "Scene video from YouTube"). Used by the app's Take a Look and by the admin preview. We talk to the
// player with the postMessage protocol of YouTube's iframe API ("listening", then onStateChange /
// infoDelivery) instead of loading its script, so the strict CSP only gains a frame-src.
//
// onEnd fires once, when the player reports the video ended. If the player never answers (blocked, an
// old browser, YouTube changed the protocol), onEnd fires after SILENT_MS so a student is never stuck
// on a step they cannot finish.
import { YOUTUBE_EMBED_ORIGIN, youtubeEmbedUrl } from '@tie/shared/domain/youtube';
import { useEffect, useRef } from 'preact/hooks';

/** From the frame's load to giving up on hearing from the player. */
const SILENT_MS = 15_000;
/** How often "listening" is repeated until the player answers. */
const HELLO_MS = 500;
/** YT.PlayerState.ENDED */
const ENDED = 0;

interface PlayerMsg {
  event?: string;
  info?: unknown;
}

export function YoutubeFrame({
  id,
  title,
  onEnd,
  class: cls,
}: {
  id: string;
  title: string;
  onEnd?: () => void;
  class?: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const end = useRef(onEnd);
  end.current = onEnd;
  const origin = typeof location === 'undefined' ? undefined : location.origin;

  useEffect(() => {
    const el = frame.current;
    if (!el || !end.current) return;
    let heard = false;
    let ended = false;
    let hello: ReturnType<typeof setInterval> | undefined;
    let silent: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (ended) return;
      ended = true;
      end.current?.();
    };
    const post = (msg: Record<string, unknown>) =>
      el.contentWindow?.postMessage(JSON.stringify({ ...msg, id: 'tie', channel: 'widget' }), YOUTUBE_EMBED_ORIGIN);
    const greet = () => {
      post({ event: 'listening' });
      post({ event: 'command', func: 'addEventListener', args: ['onStateChange'] });
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== YOUTUBE_EMBED_ORIGIN || e.source !== el.contentWindow) return;
      let m: PlayerMsg | null = null;
      try {
        m = (typeof e.data === 'string' ? JSON.parse(e.data) : e.data) as PlayerMsg | null;
      } catch {
        return;
      }
      if (!m || typeof m !== 'object') return;
      if (!heard) {
        heard = true;
        clearInterval(hello);
        clearTimeout(silent);
        // Subscribe once more now that the player is surely ready.
        post({ event: 'command', func: 'addEventListener', args: ['onStateChange'] });
      }
      if (m.event === 'onStateChange' && m.info === ENDED) finish();
      if (m.event === 'infoDelivery' && m.info && typeof m.info === 'object') {
        const info = m.info as { playerState?: unknown };
        if (info.playerState === ENDED) finish();
      }
    };
    const onLoad = () => {
      if (heard) return;
      greet();
      clearInterval(hello);
      hello = setInterval(greet, HELLO_MS);
      clearTimeout(silent);
      silent = setTimeout(() => {
        clearInterval(hello);
        if (!heard) finish();
      }, SILENT_MS);
    };
    window.addEventListener('message', onMessage);
    el.addEventListener('load', onLoad);
    return () => {
      window.removeEventListener('message', onMessage);
      el.removeEventListener('load', onLoad);
      clearInterval(hello);
      clearTimeout(silent);
    };
  }, [id]);

  return (
    <iframe
      ref={frame}
      class={cls}
      src={youtubeEmbedUrl(id, origin)}
      title={title}
      allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
      referrerpolicy="strict-origin-when-cross-origin"
      loading="lazy"
    />
  );
}
