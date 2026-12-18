// A YouTube video in a privacy-enhanced youtube-nocookie.com iframe (PROD, migration 0020, spec 05
// "Scene video from YouTube"). Used by the app's Take a Look and by the admin preview. We talk to the
// player with the postMessage protocol of YouTube's iframe API ("listening", then onStateChange /
// infoDelivery) instead of loading its script, so the strict CSP only gains a frame-src.
//
// onEnd fires once, when the player reports the video ended. If the player never answers (blocked, an
// old browser, YouTube changed the protocol), onEnd fires after SILENT_MS so a student is never stuck
// on a step they cannot finish.
//
// Keep the synchronized text and video together in fullscreen (fullscreen.ts: real fullscreen where the
// browser allows it, else the box pinned over the page, turned sideways on an upright phone).
//
// The Extra player (PROD, migration 0028) drives the video itself: `control` gets play / pause / seek,
// `onTime` hears the time while it plays, `inline` starts it without going fullscreen and `bare` hides
// YouTube's control bar (the screen draws its own subtitles and buttons over the picture).
import { type CaptionLine, type CaptionStyle, captionAt, defaultCaptionStyle } from '@tie/shared/domain/captions';
import { YOUTUBE_EMBED_ORIGIN, youtubeEmbedUrl, youtubeThumbnailUrl } from '@tie/shared/domain/youtube';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../icons';
import { FAKE_FULLSCREEN, useFullscreen, useTurnPhone } from './fullscreen';

/** From the frame's load to giving up on hearing from the player. */
const SILENT_MS = 15_000;
/** How often "listening" is repeated until the player answers. */
const HELLO_MS = 500;
/** YT.PlayerState.ENDED */
const ENDED = 0;
/** YT.PlayerState.PLAYING */
const PLAYING = 1;
/** YT.PlayerState.PAUSED and BUFFERING */
const PAUSED = 2;
const BUFFERING = 3;
/** YouTube draws a pause button over the middle for about 4 s whenever the video starts, resumes or jumps. */
const VEIL_MS = 5000;
/** From the learner's tap to taking the start as refused by the browser (then the tap goes to YouTube). */
const REFUSED_MS = 5000;
/** How often the caption on screen is checked while the video plays. */
const TICK_MS = 100;

interface PlayerInfo {
  currentTime?: unknown;
  playerState?: unknown;
  playbackRate?: unknown;
  duration?: unknown;
}

interface PlayerMsg {
  event?: string;
  info?: unknown;
}

/** What a screen can do with the video (YoutubeFrame's `control`). */
export interface YoutubeControl {
  play(): void;
  pause(): void;
  /** Jumps to `seconds`; `play` also starts the video there (hiding the poster). */
  seek(seconds: number, play?: boolean): void;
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

/** "1:05" */
const clockText = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

/** The padlock over a scene while the phone is upright: what to do, and why. */
export function TurnLock() {
  return (
    <div class="yt-turn" role="note">
      <span class="yt-turn-i" aria-hidden="true">
        <Icon name="lock" size={20} />
      </span>
      <b>Vire o celular para assistir</b>
      <span>Deitado, o vídeo ocupa a tela toda e fica fácil ler a legenda.</span>
      <small>Não girou? Desligue a trava de rotação do celular.</small>
    </div>
  );
}

function FullIcon({ full }: { full: boolean }) {
  return (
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
  );
}

export function YoutubeFrame({
  id,
  title,
  onEnd,
  locked: shut = false,
  captions,
  captionStyle,
  previewLine,
  class: cls,
  control,
  onTime,
  onTap,
  inline = false,
  bare = false,
  sideways = false,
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
  /** Filled with the video's controls while the frame is mounted: the screen drives the video. */
  control?: { current: YoutubeControl | null };
  /** The video's time (seconds) and whether it plays, as the player reports it and every TICK_MS. */
  onTime?: (seconds: number, playing: boolean) => void;
  /** A tap on the picture or the poster, for a screen that drives the video (`control`). */
  onTap?: (ev: MouseEvent) => void;
  /** Start in place: no fullscreen when the learner starts the video. */
  inline?: boolean;
  /**
   * Only the picture: none of YouTube's own interface (title, channel, control bar, logo, "more videos").
   * The iframe is taller than the picture, so the bars YouTube draws at its top and bottom edges fall
   * outside the clipped frame, and a layer over it keeps taps away from YouTube. The pause button it
   * draws in the middle cannot be switched off: the iframe is laid out at twice the size and scaled
   * down, which halves the button, and a small soft patch (`.yt-veil`) melts it into the picture.
   * Without `control` the frame draws its own small controls (play/pause, position, fullscreen).
   */
  bare?: boolean;
  /** On a phone, plays only with it sideways: upright, a padlock asks for the phone to be turned. */
  sideways?: boolean;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const captioned = !!captions?.length;
  /** The caption box wraps the player: captions, a bare picture, or both. */
  const boxed = captioned || bare;
  /** No screen drives the video: the frame's own controls do. */
  const own = bare && !control;
  const timeCb = useRef(onTime);
  timeCb.current = onTime;
  /** The time is followed for the captions, the frame's own controls or the screen. */
  const tracked = captioned || own || !!onTime;
  const fs = useFullscreen(box);
  const fsRef = useRef(fs);
  fsRef.current = fs;
  /** Last time the player reported, and when: the time in between is counted here. */
  const clock = useRef({ at: 0, time: 0, rate: 1, playing: false });
  const [time, setTimeState] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [duration, setDuration] = useState(0);
  /** `wait`: started, no picture yet; `refused`: the browser wants the tap on the player itself. */
  const [phase, setPhase] = useState<'idle' | 'wait' | 'on' | 'refused'>('idle');
  const waitT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const buffering = useRef(false);
  const [veil, setVeil] = useState(true);
  const veilT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The own controls show while paused and for a moment after a tap. */
  const [awake, setAwake] = useState(false);
  const awakeT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const setTime = (t: number) => {
    setTimeState(t);
    timeCb.current?.(t, clock.current.playing);
  };
  const bareRef = useRef(bare);
  bareRef.current = bare;
  const end = useRef(onEnd);
  end.current = onEnd;
  const [started, setStarted] = useState(false);
  const startedRef = useRef(false);
  const lockedRef = useRef(shut);
  lockedRef.current = shut;
  const ready = useRef(false);
  const pendingStart = useRef(false);
  /** A seek asked before the player could take it: sent once it answers. */
  const pendingSeek = useRef<number | null>(null);
  const seekAt = useRef(0);
  const fallback = useRef<(() => void) | null>(null);
  const origin = typeof location === 'undefined' ? undefined : location.origin;

  const command = (func: string, args: unknown[] = []) =>
    frame.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'command', func, args, id: 'tie', channel: 'widget' }),
      YOUTUBE_EMBED_ORIGIN,
    );
  const pause = () => command('pauseVideo');
  const awaitPicture = () => {
    clearTimeout(waitT.current);
    waitT.current = setTimeout(() => {
      if (buffering.current) awaitPicture();
      else setPhase((p) => (p === 'wait' ? 'refused' : p));
    }, REFUSED_MS);
  };
  const drawVeil = () => {
    setVeil(true);
    clearTimeout(veilT.current);
    veilT.current = setTimeout(() => setVeil(false), VEIL_MS);
  };
  useEffect(() => {
    if (playing) drawVeil();
  }, [playing]);
  /** The next play goes fullscreen: the first one, and the one after the phone was turned upright. */
  const goFull = useRef(true);
  const turn = useTurnPhone(sideways && !shut, box, fs, () => {
    goFull.current = true;
    pendingStart.current = false;
    if (startedRef.current) pause();
    if (phase === 'on' || phase === 'idle') return;
    // Turned before the first picture: back to the poster.
    clearTimeout(waitT.current);
    startedRef.current = false;
    setStarted(false);
    setPhase('idle');
  });
  const locked = shut || turn;
  // A start still on its way to the player when the phone was turned.
  useEffect(() => {
    if (turn && playing) pause();
  }, [turn, playing]);
  const play = () => {
    const el = frame.current;
    if (!el || locked) return;
    if (!startedRef.current) {
      setPhase('wait');
      awaitPicture();
    }
    startedRef.current = true;
    // A resume after the learner left fullscreen stays where they put it.
    if (!inline && goFull.current) {
      goFull.current = false;
      if (boxed) fs.enter();
      else if (typeof el.requestFullscreen === 'function') void el.requestFullscreen().catch(() => {});
    }
    if (ready.current) command('playVideo');
    else pendingStart.current = true;
    fallback.current?.();
    setStarted(true);
  };
  const seek = (seconds: number, andPlay = false) => {
    const c = clock.current;
    c.time = Math.max(0, seconds);
    c.at = performance.now();
    setTime(c.time);
    pendingSeek.current = c.time;
    seekAt.current = c.at;
    if (ready.current) command('seekTo', [c.time, true]);
    drawVeil();
    if (andPlay) play();
  };
  const wake = () => {
    setAwake(true);
    clearTimeout(awakeT.current);
    awakeT.current = setTimeout(() => setAwake(false), 2500);
  };
  const tap = (ev: MouseEvent) => {
    if (locked) return;
    if (onTap) return onTap(ev);
    if (!own) return;
    wake();
    if (clock.current.playing) pause();
    else play();
  };
  if (control) control.current = { play, pause, seek };
  useEffect(
    () => () => {
      if (control) control.current = null;
      clearTimeout(awakeT.current);
      clearTimeout(waitT.current);
      clearTimeout(veilT.current);
    },
    [control],
  );

  useEffect(() => {
    const el = frame.current;
    if (!el || (!end.current && !tracked)) return;
    clock.current = { at: 0, time: 0, rate: 1, playing: false };
    setTime(0);
    setPlaying(false);
    setPaused(false);
    setPhase('idle');
    setStarted(false);
    startedRef.current = false;
    goFull.current = true;
    ready.current = false;
    pendingStart.current = false;
    let heard = false;
    let ended = false;
    let hello: ReturnType<typeof setInterval> | undefined;
    let silent: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (ended || lockedRef.current || !startedRef.current) return;
      ended = true;
      if (box.current) fsRef.current.exit();
      const fsEl = document.fullscreenElement;
      if (fsEl && fsEl === el) void document.exitFullscreen().catch(() => {});
      // Bare: the poster covers the end screen of suggested videos YouTube draws over the picture.
      if (bareRef.current) {
        startedRef.current = false;
        goFull.current = true;
        setStarted(false);
        setPhase('idle');
      }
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
      if (typeof info.playerState === 'number') {
        c.playing = info.playerState === PLAYING;
        buffering.current = info.playerState === BUFFERING;
        setPaused(info.playerState === PAUSED);
        if (c.playing && startedRef.current) setPhase('on');
      }
      if (typeof info.duration === 'number' && info.duration > 0) setDuration(info.duration);
      setPlaying(c.playing);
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
        if (pendingSeek.current !== null) post({ event: 'command', func: 'seekTo', args: [pendingSeek.current, true] });
      }
      if (m.event === 'onStateChange') {
        // Bare: the screen draws its own subtitles, so YouTube's captions (on by the viewer's
        // preference or the video's) are switched off whenever the video starts.
        if (bareRef.current && m.info === PLAYING) {
          post({ event: 'command', func: 'unloadModule', args: ['captions'] });
          post({ event: 'command', func: 'unloadModule', args: ['cc'] });
        }
        sync({ playerState: m.info });
        if (m.info === ENDED) finish();
      }
      if (m.event === 'infoDelivery' && m.info && typeof m.info === 'object') {
        let info = m.info as PlayerInfo;
        // The player took the seek once it reports a time near it; until then (3 s at most) a report
        // of the old time would pull the clock back.
        const target = pendingSeek.current;
        if (target !== null && typeof info.currentTime === 'number') {
          if (Math.abs(info.currentTime - target) < 1.5 || performance.now() - seekAt.current > 3000)
            pendingSeek.current = null;
          else info = { ...info, currentTime: undefined };
        }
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
  }, [id, tracked]);

  useEffect(() => {
    if (!tracked) return;
    const tick = setInterval(() => {
      const c = clock.current;
      if (c.playing) setTime(c.time + ((performance.now() - c.at) / 1000) * c.rate);
    }, TICK_MS);
    return () => clearInterval(tick);
  }, [tracked]);

  const iframe = (
    <iframe
      ref={frame}
      class={bare ? `yt-f${cls ? ` ${cls}` : ''}` : cls}
      src={youtubeEmbedUrl(id, origin, { fullscreen: !boxed && !bare, controls: !bare })}
      title={title}
      allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
      allowFullScreen={!bare}
      referrerpolicy="strict-origin-when-cross-origin"
      loading="lazy"
      tabIndex={bare ? -1 : undefined}
      onLoad={() => {
        ready.current = true;
        if (!pendingStart.current) return;
        pendingStart.current = false;
        command('playVideo');
      }}
      style={{ pointerEvents: locked || (bare && phase !== 'refused') ? 'none' : undefined }}
    />
  );
  const player = (
    <>
      {bare ? <div class="yt-crop">{iframe}</div> : iframe}
      {bare && started && (veil || !playing) && phase === 'on' ? <div class="yt-veil" aria-hidden="true" /> : null}
      {bare && started && phase !== 'refused' ? <div class="yt-shield" aria-hidden="true" onClick={tap} /> : null}
      {bare && phase === 'wait' ? (
        <div class="pl-yt-poster yt-wait" aria-hidden="true">
          <img src={youtubeThumbnailUrl(id)} alt="" />
          <span />
        </div>
      ) : null}
      {!started ? (
        <button
          class="pl-yt-poster"
          type="button"
          aria-label={inline ? 'Assistir ao vídeo' : 'Assistir ao vídeo em tela cheia'}
          disabled={locked}
          onClick={(ev) => (onTap ? onTap(ev) : play())}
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
  if (!boxed) return player;
  const style = captionStyle ?? defaultCaptionStyle;
  const full = fs.full;
  return (
    <div class={`yt-cc${full ? ' full' : ''}${fs.pinned ? ` ${FAKE_FULLSCREEN}` : ''}`} ref={box}>
      <div class="yt-cc-v">
        {player}
        {captioned && line && !turn ? <CaptionOverlay line={line} style={style} /> : null}
        {own && phase === 'on' && paused && !turn ? (
          <span class="pl-yt-play yt-paused" aria-hidden="true">
            <Icon name="play" size={28} />
          </span>
        ) : null}
        {own && phase === 'on' && !turn ? (
          <div class={`yt-bar${paused || awake ? ' on' : ''}`}>
            <button
              type="button"
              class="yt-b"
              aria-label={playing ? 'Pausar' : 'Continuar'}
              onClick={() => {
                wake();
                if (playing) pause();
                else play();
              }}
            >
              <Icon name={playing ? 'pause' : 'play'} size={20} />
            </button>
            <input
              type="range"
              class="yt-seek"
              aria-label="Posição do vídeo"
              min={0}
              max={duration || 1}
              step={0.1}
              value={Math.min(time, duration || 1)}
              onInput={(e) => {
                wake();
                seek(Number((e.currentTarget as HTMLInputElement).value));
              }}
            />
            <span class="yt-time">
              {clockText(time)}
              {duration ? ` / ${clockText(duration)}` : ''}
            </span>
            <button
              type="button"
              class="yt-b"
              aria-label={full ? 'Sair da tela cheia' : 'Tela cheia'}
              onClick={() => {
                wake();
                fs.toggle();
              }}
            >
              <FullIcon full={full} />
            </button>
          </div>
        ) : null}
        {!bare && captioned && started ? (
          <button
            type="button"
            class="yt-cc-f"
            aria-label={full ? 'Sair da tela cheia' : 'Tela cheia'}
            title={full ? 'Sair da tela cheia' : 'Tela cheia'}
            onClick={fs.toggle}
          >
            <FullIcon full={full} />
          </button>
        ) : null}
        {turn ? <TurnLock /> : null}
      </div>
    </div>
  );
}
