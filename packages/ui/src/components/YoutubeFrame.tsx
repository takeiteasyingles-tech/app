// A YouTube video in a privacy-enhanced youtube-nocookie.com iframe (PROD, migration 0020, spec 05
// "Scene video from YouTube"). Used by the app's Take a Look and by the admin preview. We talk to the
// player with the postMessage protocol of YouTube's iframe API ("listening", then onStateChange /
// infoDelivery) instead of loading its script, so the strict CSP only gains a frame-src.
//
// onEnd fires once, when the player reports the video ended. If the player never answers (blocked, an
// old browser, YouTube changed the protocol), onEnd fires after SILENT_MS so a student is never stuck
// on a step they cannot finish.
//
// Keep the synchronized text and video together in fullscreen.
import { type CaptionLine, type CaptionStyle, captionAt, defaultCaptionStyle } from '@tie/shared/domain/captions';
import { YOUTUBE_EMBED_ORIGIN, youtubeEmbedUrl, youtubeThumbnailUrl } from '@tie/shared/domain/youtube';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../icons';

/** From the frame's load to giving up on hearing from the player. */
const SILENT_MS = 15_000;
/** How often "listening" is repeated until the player answers. */
const HELLO_MS = 500;
/** YT.PlayerState.ENDED */
const ENDED = 0;
/** YT.PlayerState.PLAYING */
const PLAYING = 1;
/** How often the caption on screen is checked while the video plays. */
const TICK_MS = 100;

interface PlayerInfo {
  currentTime?: unknown;
  playerState?: unknown;
  playbackRate?: unknown;
}

interface PlayerMsg {
  event?: string;
  info?: unknown;
}

function lineStyle(s: CaptionStyle['en']) {
  const blur = [0, 0.09, 0.16, 0.25][s.strength];
  return {
    fontFamily: s.font + ', sans-serif',
    fontWeight: s.weight,
    fontSize: s.size + '%',
    color: s.color,
    textShadow: s.strength ? '0 0.06em ' + blur + 'em ' + s.shadow + ', 0 0 0.08em ' + s.shadow : 'none',
  };
}

export function CaptionOverlay({ line, style }: { line: Pick<CaptionLine, 'en' | 'pt'>; style: CaptionStyle }) {
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const area = layer.current;
    const text = area?.firstElementChild as HTMLElement | null;
    if (!area || !text) return;
    const fit = () => {
      text.style.transform = 'scale(' + Math.min(1, area.clientHeight / Math.max(1, text.offsetHeight)) + ')';
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(area);
    observer.observe(text);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={layer} class="yt-cc-b" style={{ bottom: style.bottom + '%' }}>
      <div class="yt-cc-t">
        <p lang="en" style={lineStyle(style.en)}>
          {line.en}
        </p>
        {line.pt ? (
          <p lang="pt-BR" style={lineStyle(style.pt)}>
            {line.pt}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function YoutubeFrame({
  id,
  title,
  onEnd,
  locked = false,
  captions,
  captionStyle,
  previewLine,
  class: cls,
}: {
  id: string;
  title: string;
  onEnd?: () => void;
  /** Prevents the player from starting until the lesson prerequisite is complete. */
  locked?: boolean;
  captionStyle?: CaptionStyle | null;
  previewLine?: CaptionLine;
  captions?: readonly CaptionLine[];
  class?: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const captioned = !!captions?.length;
  /** iPhone's Safari only lets a video go fullscreen: there YouTube's own button stays. */
  const canFull =
    captioned && typeof document !== 'undefined' && typeof document.documentElement.requestFullscreen === 'function';
  /** Last time the player reported, and when: the time in between is counted here. */
  const clock = useRef({ at: 0, time: 0, rate: 1, playing: false });
  const [time, setTime] = useState(0);
  const [full, setFull] = useState(false);
  const end = useRef(onEnd);
  end.current = onEnd;
  const [started, setStarted] = useState(false);
  const startedRef = useRef(false);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const ready = useRef(false);
  const pendingStart = useRef(false);
  const fallback = useRef<(() => void) | null>(null);
  const origin = typeof location === 'undefined' ? undefined : location.origin;

  const play = () => {
    const el = frame.current;
    if (!el || locked) return;
    startedRef.current = true;
    const target = captioned ? box.current : el;
    if (typeof target?.requestFullscreen === 'function') void target.requestFullscreen().catch(() => {});
    if (ready.current) {
      el.contentWindow?.postMessage(
        JSON.stringify({ event: 'command', func: 'playVideo', args: [], id: 'tie', channel: 'widget' }),
        YOUTUBE_EMBED_ORIGIN,
      );
    } else pendingStart.current = true;
    fallback.current?.();
    setStarted(true);
  };

  useEffect(() => {
    const el = frame.current;
    if (!el || (!end.current && !captioned)) return;
    clock.current = { at: 0, time: 0, rate: 1, playing: false };
    setTime(0);
    setStarted(false);
    startedRef.current = false;
    ready.current = false;
    pendingStart.current = false;
    let heard = false;
    let ended = false;
    let hello: ReturnType<typeof setInterval> | undefined;
    let silent: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (ended || lockedRef.current || !startedRef.current) return;
      ended = true;
      const fs = document.fullscreenElement;
      if (fs && (fs === el || fs === box.current)) void document.exitFullscreen().catch(() => {});
      end.current?.();
    };
    const scheduleFallback = () => {
      clearTimeout(silent);
      silent = setTimeout(() => {
        if (!heard && startedRef.current) finish();
      }, SILENT_MS);
    };
    fallback.current = scheduleFallback;
    const post = (msg: Record<string, unknown>) =>
      el.contentWindow?.postMessage(JSON.stringify({ ...msg, id: 'tie', channel: 'widget' }), YOUTUBE_EMBED_ORIGIN);
    const greet = () => {
      post({ event: 'listening' });
      post({ event: 'command', func: 'addEventListener', args: ['onStateChange'] });
    };
    const sync = (info: PlayerInfo) => {
      const c = clock.current;
      const now = performance.now();
      // Keep the time counted so far before the state or the speed changes.
      if (c.playing) c.time += ((now - c.at) / 1000) * c.rate;
      c.at = now;
      if (typeof info.currentTime === 'number') c.time = info.currentTime;
      if (typeof info.playbackRate === 'number' && info.playbackRate > 0) c.rate = info.playbackRate;
      if (typeof info.playerState === 'number') c.playing = info.playerState === PLAYING;
      setTime(c.time);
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
      if (m.event === 'onStateChange') {
        sync({ playerState: m.info });
        if (m.info === ENDED) finish();
      }
      if (m.event === 'infoDelivery' && m.info && typeof m.info === 'object') {
        const info = m.info as PlayerInfo;
        sync(info);
        if (info.playerState === ENDED) finish();
      }
    };
    const onLoad = () => {
      if (heard) return;
      greet();
      clearInterval(hello);
      hello = setInterval(greet, HELLO_MS);
      clearTimeout(silent);
      if (startedRef.current) scheduleFallback();
    };
    window.addEventListener('message', onMessage);
    el.addEventListener('load', onLoad);
    return () => {
      window.removeEventListener('message', onMessage);
      el.removeEventListener('load', onLoad);
      clearInterval(hello);
      clearTimeout(silent);
      fallback.current = null;
    };
  }, [id, captioned]);

  useEffect(() => {
    if (!captioned) return;
    const tick = setInterval(() => {
      const c = clock.current;
      if (c.playing) setTime(c.time + ((performance.now() - c.at) / 1000) * c.rate);
    }, TICK_MS);
    const onFull = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener('fullscreenchange', onFull);
    return () => {
      clearInterval(tick);
      document.removeEventListener('fullscreenchange', onFull);
    };
  }, [captioned]);

  const player = (
    <>
      <iframe
        ref={frame}
        class={cls}
        src={youtubeEmbedUrl(id, origin, { fullscreen: !canFull })}
        title={title}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        referrerpolicy="strict-origin-when-cross-origin"
        loading="lazy"
        onLoad={() => {
          ready.current = true;
          if (!pendingStart.current) return;
          pendingStart.current = false;
          frame.current?.contentWindow?.postMessage(
            JSON.stringify({ event: 'command', func: 'playVideo', args: [], id: 'tie', channel: 'widget' }),
            YOUTUBE_EMBED_ORIGIN,
          );
        }}
        style={{ pointerEvents: locked ? 'none' : undefined }}
      />
      {!started ? (
        <button
          class="pl-yt-poster"
          type="button"
          aria-label="Assistir ao vídeo em tela cheia"
          disabled={locked}
          onClick={play}
        >
          <img src={youtubeThumbnailUrl(id)} alt="" loading="lazy" />
          <span class="pl-yt-play" aria-hidden="true">
            <Icon name="play" size={28} />
          </span>
        </button>
      ) : null}
    </>
  );
  const line = started && captions ? captionAt(captions, time) : previewLine;
  if (!captions || !captioned) return player;
  const style = captionStyle ?? defaultCaptionStyle;
  return (
    <div class={`yt-cc${full ? ' full' : ''}`} ref={box}>
      <div class="yt-cc-v">
        {player}
        {line ? <CaptionOverlay line={line} style={style} /> : null}
        {canFull && started ? (
          <button
            type="button"
            class="yt-cc-f"
            aria-label={full ? 'Sair da tela cheia' : 'Tela cheia'}
            title={full ? 'Sair da tela cheia' : 'Tela cheia'}
            onClick={() => {
              if (full) void document.exitFullscreen().catch(() => {});
              else void box.current?.requestFullscreen().catch(() => {});
            }}
          >
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              aria-hidden="true"
            >
              <path d={full ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} />
            </svg>
          </button>
        ) : null}
      </div>
    </div>
  );
}
