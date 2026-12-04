// Episode player (#/episodio/:ep/:step?), port of prototipo/js/screens/player.js: head with the
// 10-step bar, the episode map (bottom sheet on mobile, 300px aside on desktop), the step body and
// the foot whose Next is gated by the shared need(). Progress is server-authoritative: media endings
// post step-ok, Next posts advance (the server re-runs need(); a refusal rolls prog back and the
// route falls back to the last reached step), exercises and Mic scores are graded/recorded by the
// server, and its award results play the prototype's toasts, sfx and confetti.

import { signal } from '@preact/signals';
import { FLAGS, STEP } from '@tie/shared/constants';
import type { Catalog, Episode } from '@tie/shared/content/schema';
import type { MicScoreSource } from '@tie/shared/contracts/progress';
import { gate } from '@tie/shared/domain/gating';
import { defaults } from '@tie/shared/domain/personalize';
import { lyricLineAt } from '@tie/shared/domain/songSync';
import { stepKey, type TieState } from '@tie/shared/state';
import { confetti, Icon, Segs, toast, uiConfig } from '@tie/ui';
import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { aiOnline, pronounce } from '../../core/aiClient';
import { enterVideoFullscreen } from '../../core/screen';
import { sfx, synth } from '../../core/sound';
import { speech } from '../../core/speech';
import { Overlay, type ScreenProps, useChrome } from '../../frame';
import { go, replace, route } from '../../router';
import { layoutOf } from '../../shell';
import {
  advanceStep,
  answerExercise,
  catalog,
  catalogImage,
  finishEpisode,
  loadCatalog,
  loadEpisode,
  markStep,
  saveMicScore,
  state,
  useContent,
} from '../../store';
import { submitStepFeedback } from '../../store/feedback';
import {
  fresh,
  heard,
  isSong,
  lookHeard,
  lyricRows,
  type MicFeedback,
  type PState,
  pad2,
  remember,
  type StepActions,
  type StepCtx,
  stepAudio,
  type Tap,
} from './model';
import { StepFeedback } from './StepFeedback';
import { renderStep } from './steps';
import './player.css';

/** Episodes already loaded this page: a step change (a new route) renders at once, without a blank frame. */
const loaded = new Map<number, Episode>();

/**
 * The player's progress writes (step-ok, advance, episode-done) go out one after the other, so a Next
 * pressed right after a media ending reaches the server after that step's step-ok, never before it.
 */
let writes: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const p = writes.then(fn, fn);
  writes = p.catch(() => undefined);
  return p;
}

/**
 * Writes waiting in serial() have not applied their optimistic patch yet (send() applies it when the
 * request starts). Until they settle, the player overlays them on the store, so a Next pressed while
 * an earlier write is in flight is not bounced back by the "step > prog" redirect and a media ending
 * unlocks Next at once. On settle the overlay entry goes away: the store then holds the confirmed
 * value (or the queued-offline optimistic one), or the rolled-back one after a refusal.
 */
const pend = signal<{ prog: Readonly<Record<string, number>>; ok: Readonly<Record<string, true>> }>({
  prog: {},
  ok: {},
});

/** The store as the player sees it: confirmed state plus the writes still waiting in serial(). */
function view(s: TieState): TieState {
  const p = pend.value;
  const progKeys = Object.keys(p.prog);
  const okKeys = Object.keys(p.ok);
  if (!progKeys.length && !okKeys.length) return s;
  const prog: Record<string, number> = { ...s.prog };
  for (const k of progKeys) prog[k] = Math.max(prog[k] || 1, p.prog[k] ?? 1);
  return { ...s, prog, stepOk: okKeys.length ? { ...s.stepOk, ...p.ok } : s.stepOk };
}

/** Runs a serialized write with its overlay entry in place until the request settles. */
function pending<T>(entry: { prog?: [string, number]; ok?: string }, fn: () => Promise<T>): Promise<T> {
  const cur = pend.value;
  pend.value = {
    prog: entry.prog ? { ...cur.prog, [entry.prog[0]]: entry.prog[1] } : cur.prog,
    ok: entry.ok ? { ...cur.ok, [entry.ok]: true } : cur.ok,
  };
  const clear = () => {
    const now = pend.value;
    const prog = { ...now.prog };
    const ok = { ...now.ok };
    // A later advance of the same episode replaced this entry: it clears its own.
    if (entry.prog && prog[entry.prog[0]] === entry.prog[1]) delete prog[entry.prog[0]];
    if (entry.ok) delete ok[entry.ok];
    pend.value = { prog, ok };
  };
  const p = serial(fn);
  p.then(clear, clear);
  return p;
}

const tap: Tap = (fn) => (ev) => {
  ev.preventDefault();
  uiConfig.sfx('tick');
  fn();
};

/** stopAll(): every sound of the step stops (on step change, on leave, on pause). */
function stopAll(P: PState): void {
  if (P.audio) {
    P.audio.pause();
    P.audio = null;
  }
  synth.stop();
  speech.stop();
  P.playing = false;
  clearInterval(P.timer);
  P.tk++;
}

export default function Player({ params }: ScreenProps) {
  const num = Number(params.ep);
  const { data, error } = useContent(
    () =>
      loadEpisode(num).then((e) => {
        loaded.set(num, e);
        return e;
      }),
    [num],
  );
  const Ep = data ?? loaded.get(num) ?? null;
  const cat = catalog.value;
  useEffect(() => {
    if (!catalog.value) void loadCatalog().catch(() => {});
  }, []);

  const s = view(state.value);
  const prog = s.prog[num] || 1;
  const step = Number(params.step) || (prog >= STEP.LAST ? 1 : prog);
  // The trilha lock (the server's assertOpen): an unfinished episode opens only once every earlier
  // published one is done. A deep link to a locked episode goes back to the trilha, saying why,
  // instead of showing a player whose every step the server would refuse.
  const lockedBy =
    cat && Number.isInteger(num) && !s.epsDone[num]
      ? (cat.episodes
          .filter((x) => x.status === 'published' && x.num < num)
          .map((x) => x.num)
          .sort((x, y) => x - y)
          .find((n) => !s.epsDone[n]) ?? null)
      : null;
  // Unknown episode → trilha. No shortcut: a link to a step ahead lands on the last reached step.
  const redirect =
    !Number.isInteger(num) || (error && !Ep) || lockedBy != null
      ? 'trilha'
      : Ep && step > prog
        ? `episodio/${num}/${prog}`
        : '';
  useLayoutEffect(() => {
    if (!redirect) return;
    if (lockedBy != null) toast(`Termine o episódio ${lockedBy} para abrir este.`);
    replace(redirect);
  }, [redirect]);

  if (redirect || !Ep || !cat) return null;
  return <PlayerView key={`${num}-${step}`} Ep={Ep} cat={cat} step={step} />;
}

function PlayerView({ Ep, cat, step }: { Ep: Episode; cat: Catalog; step: number }) {
  const s = view(state.value);
  const [, setTick] = useState(0);
  const re = () => setTick((n) => n + 1);
  const ref = useRef<PState | null>(null);
  ref.current ??= fresh(Ep.num, step, s);
  const P = ref.current;
  const scrollRef = useRef<HTMLDivElement>(null);
  const toTop = useRef(false);
  const desk = layoutOf(s) === 'desktop';
  const STEPS = cat.steps;
  const cur = STEPS[step - 1];
  const [feedback, setFeedback] = useState<{ resume: () => void } | null>(null);
  const requestFeedback = (resume: () => void) => {
    if (!state.value.flags[FLAGS.stepFeedback]) {
      resume();
      return;
    }
    if (feedback) return;
    stopAll(P);
    P.sheet = false;
    setFeedback({ resume });
  };

  useChrome({ title: `Ep. ${Ep.num} · ${cur?.name ?? ''}` });

  // leave(): stop every sound, drop a recording in progress; trans/speed carry over to the next step.
  useEffect(
    () => () => {
      P.dead = true;
      P.cancelRec?.();
      stopAll(P);
      const r = route.value;
      remember(P, r.name === 'player' && Number(r.params.ep) === P.ep);
    },
    [],
  );

  // Auto-scroll: the line being spoken (Take It In) or sung (the song steps) stays in the middle of the screen.
  useEffect(() => {
    if (!P.playing || !(isSong(step) || step === STEP.DIALOG)) return;
    const at = step === STEP.DIALOG ? P.line : (lyricRows(Ep.lyrics).of[P.line] ?? P.line);
    document.getElementById(`${step === STEP.DIALOG ? 'dl' : 'ly'}${at}`)?.scrollIntoView({
      block: 'center',
      behavior: 'smooth',
    });
  }, [P.line, P.playing]);

  useLayoutEffect(() => {
    if (toTop.current && scrollRef.current) scrollRef.current.scrollTop = 0;
    toTop.current = false;
  });

  // Take Action: once a question is answered, the feedback grows the card and pushes the
  // "Próxima pergunta" row under the fixed foot on a phone, so bring that row into view.
  const revealNav = useRef(false);
  useEffect(() => {
    if (!revealNav.current) return;
    revealNav.current = false;
    scrollRef.current?.querySelector('.pl-exnav')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });

  // The map sheet is a modal: focus moves to its Fechar button, Escape closes it, Tab stays inside,
  // and closing gives focus back to the control that opened it (the prototype had none of this).
  const sheetRef = useRef<HTMLDivElement>(null);
  const sheetClose = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!P.sheet) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    sheetClose.current?.focus();
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        P.sheet = false;
        re();
        return;
      }
      if (ev.key !== 'Tab' || !sheetRef.current) return;
      const els = Array.from(sheetRef.current.querySelectorAll<HTMLElement>('button:not([disabled])'));
      const first = els[0];
      const last = els[els.length - 1];
      if (!first || !last) return;
      const at = document.activeElement;
      const inside = at instanceof Node && sheetRef.current.contains(at);
      if (!inside || (ev.shiftKey && at === first) || (!ev.shiftKey && at === last)) {
        ev.preventDefault();
        (ev.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (!P.dead && opener?.isConnected) opener.focus();
    };
  }, [P.sheet]);

  // Take the Mic's phrase modal: focus moves to its Fechar button, Escape closes it, and closing gives
  // focus back to the phrase card that opened it.
  useEffect(() => {
    if (!P.micOpen) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.querySelector<HTMLElement>('.pl-micm .pl-micx')?.focus();
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      actions.micClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (!P.dead && opener?.isConnected) opener.focus();
    };
  }, [P.micOpen]);

  // PROD (spec 05 "Lesson voices"): while the lesson is open, its lines ask for the lesson's voices.
  useEffect(() => {
    speech.setLesson(Ep.num, step);
    return () => speech.setLesson(null);
  }, [Ep.num, step]);

  // The intro/song duration shows before the first play ("0:00 / 0:58", not the prototype's "0:00 / —"):
  // only the file's metadata is fetched.
  useEffect(() => {
    const src = stepAudio(Ep, step);
    if (!src) return;
    const probe = new Audio();
    probe.preload = 'metadata';
    const onMeta = () => {
      if (P.dead || P.aD || !Number.isFinite(probe.duration) || probe.duration <= 0) return;
      P.aD = probe.duration;
      re();
    };
    probe.addEventListener('loadedmetadata', onMeta);
    probe.src = src;
    return () => {
      probe.removeEventListener('loadedmetadata', onMeta);
      probe.removeAttribute('src');
      probe.load();
    };
  }, []);

  /** mark(n): the step's media or dialogue finished (the sing-along also earns `song` on the server). */
  const mark = (n: number) => {
    const key = stepKey(Ep.num, n);
    if (P.dead || view(state.value).stepOk[key]) return;
    sfx.ok();
    // Next unlocks now (overlay), even while an earlier write is still in flight.
    void pending({ ok: key }, () => markStep(Ep.num, n));
  };

  /** setStep(n, award): advancing past prog asks the server (need() + `step` award + unlocked cards). */
  const moveStep = (n: number, award = false) => {
    // The new prog is in place before go(): the next route renders as reached, not redirected back.
    if (award && n > (view(state.value).prog[Ep.num] || 1)) {
      void pending({ prog: [String(Ep.num), n] }, () => advanceStep(Ep.num, n));
    }
    go(`episodio/${Ep.num}/${n}`);
  };
  const setStep = (n: number, award = false) => {
    if (n > step) requestFeedback(() => moveStep(n, award));
    else moveStep(n, award);
  };

  const close = () => {
    stopAll(P);
    re();
    go('inicio');
  };

  const continueNext = () => {
    if (gate(Ep, view(state.value), step) || P.finishing) return;
    if (step === STEP.LAST) {
      // The done screen opens only once the server has recorded the episode (or queued it offline):
      // a refusal keeps the student here, with the server's message toasted by send().
      stopAll(P);
      P.finishing = true;
      re();
      void serial(() => finishEpisode(Ep.num)).then((r) => {
        if (P.dead) return;
        P.finishing = false;
        if (r || state.value.epsDone[Ep.num]) {
          confetti();
          go(`concluido/${Ep.num}`);
        } else re();
      });
      return;
    }
    moveStep(step + 1, true);
  };
  const next = () => {
    if (gate(Ep, view(state.value), step) || P.finishing) return;
    requestFeedback(continueNext);
  };

  function speakFrom(i: number, tk: number): void {
    if (P.dead || tk !== P.tk) return;
    const len = Ep.dialog.length;
    if (!P.playing || i >= len) {
      // The whole dialogue was heard: Take It In is done (STEP.DIALOG, 4 since 0013; it said 5).
      if (P.playing && i >= len) mark(STEP.DIALOG);
      P.playing = false;
      re();
      return;
    }
    P.line = i;
    re();
    const d = Ep.dialog[i];
    if (!d || d.stage) {
      setTimeout(() => speakFrom(i + 1, tk), 900);
      return;
    }
    void speech.say(d.en, { who: d.who, rate: P.speed }).then(() => {
      if (!P.dead && P.playing && P.tk === tk && P.line === i) setTimeout(() => speakFrom(i + 1, tk), 250);
    });
  }

  const play = () => {
    const src = stepAudio(Ep, step);
    if (P.playing) {
      stopAll(P);
      re();
      return;
    }
    const len = Ep.lyrics.length;
    if (src) {
      const a = new Audio(src);
      P.audio = a;
      a.addEventListener('timeupdate', () => {
        if (P.dead || P.audio !== a) return;
        P.aT = a.currentTime;
        P.aD = Number.isFinite(a.duration) ? a.duration : 0;
        // PROD: lines with a start time follow the recording; otherwise the prototype's proportional rule.
        if (isSong(step) && len) P.line = lyricLineAt(Ep.lyrics, P.aT, P.aD);
        re();
      });
      a.addEventListener('ended', () => {
        if (P.dead || P.audio !== a) return;
        P.playing = false;
        P.audio = null;
        // Take a Look's context audio opens the scene (lookOpen); the scene video completes that step.
        if (step === STEP.LOOK) lookHeard.add(Ep.num);
        else mark(step);
        re();
      });
      // Resume where the pause left it; from the start once it played to the end.
      if (P.aD && P.aT > 0 && P.aT < P.aD - 0.5) a.currentTime = P.aT;
      else {
        P.aT = 0;
        P.line = 0;
      }
      a.play().catch(() => {
        if (P.dead || P.audio !== a) return;
        P.audio = null;
        P.playing = false;
        // A context audio that cannot play at all (missing or broken file) never keeps the scene shut.
        if (step === STEP.LOOK && a.error) {
          lookHeard.add(Ep.num);
          re();
          return;
        }
        re();
        toast('O navegador bloqueou o áudio. Toque de novo.');
      });
      P.playing = true;
      re();
      return;
    }
    if (isSong(step)) {
      // No recording: synthesized backing track, the lyrics move on every 2.6 s.
      P.playing = true;
      if (P.line >= len - 1) P.line = 0;
      synth.play({ bpm: 104, key: Ep.num * 2 });
      P.timer = setInterval(() => {
        if (P.dead) return;
        if (P.line >= len - 1) {
          stopAll(P);
          mark(step);
        } else P.line++;
        re();
      }, 2600);
      re();
      return;
    }
    if (step === STEP.INTRO) {
      // No intro recording: a 15 s jingle.
      P.playing = true;
      const tk = P.tk;
      synth.play({ bpm: 112, key: 3 });
      setTimeout(() => {
        if (!P.dead && P.playing && P.tk === tk) {
          stopAll(P);
          mark(STEP.INTRO);
          re();
        }
      }, 15000);
      re();
      return;
    }
    if (step === STEP.DIALOG) {
      P.playing = true;
      re();
      speakFrom(P.line, P.tk);
    }
  };

  const line = (i: number) => {
    const d = Ep.dialog[i];
    if (!d) return;
    P.line = i;
    if (P.playing) {
      P.tk++;
      speech.stop();
      speakFrom(i, P.tk);
      return;
    }
    re();
    if (!d.stage) void speech.say(d.en, { who: d.who, rate: P.speed });
  };

  const record = async () => {
    const idx = P.micIdx;
    const m = Ep.mic[idx];
    if (!m) return;
    if (P.mic === 'rec') {
      P.stopper?.();
      return;
    }
    // A second tap while the first recording is still being set up (the mic permission prompt) is
    // ignored: it would start a second recorder and orphan the first one.
    if (P.mic === 'busy' || P.arming) return;
    // Recording happens in the modal; a tap while the phrase is still playing skips to recording.
    P.micOpen = true;
    if (P.micHear) {
      P.micTk++;
      P.micHear = false;
      speech.stop();
    }
    re();
    let rec: Awaited<ReturnType<typeof speech.record>> | null = null;
    let lis: { stop(): void } | null = null;
    let said = '';
    // VAD: the take stops by itself once the learner has finished speaking (wired to the stopper below).
    let quiet = () => {};
    if (speech.canRecord) {
      P.arming = true;
      try {
        rec = await speech.record({ maxMs: 7000, onSilence: () => quiet() });
      } catch {
        rec = null;
      } finally {
        P.arming = false;
      }
    }
    if (P.dead || P.micIdx !== idx || !P.micOpen) {
      void rec?.stop();
      return;
    }
    sfx.rec();
    P.mic = 'rec';
    P.fb = null;
    re();
    // The recognizer could not run (no mic access for it, no network…), as opposed to hearing nothing.
    let srBroken = !speech.canListen;
    if (rec && speech.canListen) {
      lis = speech.listen({
        onInterim: (t) => {
          said = t;
        },
        onFinal: (t) => {
          said = t;
        },
        onError: (err) => {
          if (err !== 'no-speech' && err !== 'aborted') srBroken = true;
        },
      });
    }
    P.cancelRec = () => {
      lis?.stop();
      void rec?.stop();
    };
    const stopper = async () => {
      P.stopper = null;
      P.cancelRec = null;
      if (P.dead) return;
      lis?.stop();
      P.mic = 'busy';
      re();
      let fb: MicFeedback;
      let source: MicScoreSource = 'script';
      let attempt: string | undefined;
      if (rec) {
        const out = await rec.stop();
        // PROD (spec 05 "Take the Mic: real scores"): a take with no voice, or one the browser could
        // not make out while the AI is off, gets no score; the learner records it again.
        const silent = !!out.b64 && (out.voicedMs ?? 0) < speech.MIN_VOICED_MS;
        const unheard = !silent && !aiOnline.value && !srBroken && !said.trim();
        if (silent || unheard) {
          if (P.dead) return;
          if (P.micIdx === idx) {
            P.fb = null;
            P.mic = 'idle';
            re();
          }
          toast(
            silent
              ? 'Não ouvi a sua voz. Toque no microfone e fale a frase.'
              : 'Não deu para entender. Fale de novo, mais perto do microfone.',
          );
          return;
        }
        const r = await pronounce(out.b64, m.en, { heard: said, phraseId: m.id });
        fb = r;
        source = r.source === 'ia' && r.attempt ? 'ia' : 'demo';
        attempt = source === 'ia' ? r.attempt : undefined;
      } else {
        // No microphone: the phrase's scripted result.
        fb = { score: m.result, praise_pt: m.fb, issues: [] };
      }
      if (P.dead) return;
      if (P.micIdx === idx) {
        P.fb = fb;
        P.mic = 'done';
        re();
      }
      void saveMicScore(m.id, fb.score, source, attempt).then((r) => {
        // Refused by the server (e.g. an expired attempt token): the score rolled back, so the card
        // stops showing the unconfirmed result. A queued save keeps its optimistic score and its card.
        if (r || P.dead || P.fb !== fb || state.value.scores[m.id] === fb.score) return;
        P.fb = null;
        P.mic = 'idle';
        re();
      });
    };
    P.stopper = () => void stopper();
    const mine = P.stopper;
    const auto = () => {
      if (!P.dead && P.mic === 'rec' && P.stopper === mine) mine();
    };
    // Stops on silence after speech (VAD); the timer is only the cap for a take that never goes quiet.
    quiet = auto;
    setTimeout(auto, rec ? 7000 : 2000);
  };

  /** Drops a recording in progress (no score) and any phrase still playing. */
  const micHush = () => {
    if (P.mic === 'rec') {
      P.cancelRec?.();
      P.cancelRec = null;
      P.stopper = null;
      P.mic = 'idle';
    }
    P.micTk++;
    P.micHear = false;
    speech.stop();
  };

  /** A phrase card: open the modal, play the phrase, then record ("Fale agora") as soon as it ends. */
  const micPick = (i: number) => {
    const m = Ep.mic[i];
    if (!m || P.mic === 'busy' || P.arming) return;
    micHush();
    P.micIdx = i;
    P.mic = 'idle';
    P.fb = null;
    P.micOpen = true;
    P.micHear = true;
    re();
    const tk = P.micTk;
    // PROD (spec 05 "Take the Mic in the characters' voices"): the character who says it reads it.
    void speech.say(m.en, m.who ? { who: m.who } : {}).then(() => {
      if (P.dead || !P.micOpen || P.micTk !== tk || P.micIdx !== i) return;
      P.micHear = false;
      void record();
    });
  };

  const micClose = () => {
    micHush();
    P.micOpen = false;
    re();
  };

  const exGo = (d: number) => {
    const ex = Ep.ex;
    const itIdx = P.itIdx ?? 0;
    const items = ex[P.exIdx]?.items.length ?? 0;
    if (d > 0) {
      if (itIdx < items - 1) P.itIdx = itIdx + 1;
      else if (P.exIdx < ex.length - 1) {
        P.exIdx++;
        P.itIdx = 0;
      }
    } else if (itIdx > 0) P.itIdx = itIdx - 1;
    else if (P.exIdx > 0) {
      P.exIdx--;
      P.itIdx = (ex[P.exIdx]?.items.length ?? 1) - 1;
    }
    speech.stop();
    toTop.current = true;
    re();
  };

  const exPick = (x: number) => {
    const ex = Ep.ex[x];
    if (!ex) return;
    const ans = state.value.exAns;
    const j = ex.items.findIndex((it) => ans[it.id] == null);
    P.exIdx = x;
    P.itIdx = j < 0 ? 0 : j;
    speech.stop();
    toTop.current = true;
    re();
  };

  const exAudio = () => {
    const ex = Ep.ex[P.exIdx];
    if (!ex) return;
    if (ex.audio === 'song' && Ep.songAudio) {
      P.audio?.pause();
      P.audio = new Audio(Ep.songAudio);
      P.audio.play().catch(() => {});
      return;
    }
    const it = ex.items[P.itIdx || 0];
    if (it) void speech.say(it.say || it.q.replace(/[“”]/g, ''), { rate: 0.9 });
  };

  const actions: StepActions = {
    play,
    trans: () => {
      P.trans = !P.trans;
      re();
    },
    speed: (v) => {
      P.speed = v;
      re();
    },
    line,
    micPick,
    record: () => void record(),
    micClose,
    showScore: () => {
      P.showScore = true;
      re();
    },
    vidStart: (v) => {
      // The scene and the context audio never play together.
      if (P.playing) stopAll(P);
      P.vid = true;
      // PROD (spec 05 "Screen stays on; scene in fullscreen"): asked inside the tap, as browsers require.
      enterVideoFullscreen(v);
      re();
      v?.play().catch(() => {
        toast('O navegador bloqueou o vídeo. Toque de novo.');
      });
    },
    vidMeta: (d) => {
      if (P.dead || !Number.isFinite(d) || d <= 0 || P.vD === d) return;
      P.vD = d;
      re();
    },
    ex: (itemId, choice) => {
      revealNav.current = true;
      void answerExercise(itemId, choice);
    },
    exGo,
    exPick,
    exAudio,
    say: (t) => void speech.say(t),
    sayMark: (t) => {
      void speech.say(t);
      heard.add(t);
      re();
    },
    next,
  };

  const ctx: StepCtx = {
    Ep,
    cat,
    s,
    P,
    step,
    desk,
    training: s.profile ? defaults(s.profile).training : false,
    homeBg: catalogImage('bg/home') ?? '',
    a: actions,
    tap,
  };
  const part = renderStep(ctx, () => {
    // The scene (file or YouTube) ended: Take a Look is done (STEP.LOOK, 3 since 0013; it said 4).
    mark(STEP.LOOK);
    re();
  });

  const prog = s.prog[Ep.num] || step;
  const sheet = () => {
    P.sheet = !P.sheet;
    re();
  };
  const goStep = (n: number) => {
    P.sheet = false;
    setStep(n);
  };

  /**
   * The episode map. A done step says so with its green check disc ("Feito" stays for screen
   * readers), so the subtitle keeps the row's full width; a step still ahead shows "+10" centred on
   * the row's right edge. "Você está aqui" sits under the subtitle. Beside the text (the prototype)
   * the statuses squeezed the subtitles onto 2-3 lines in the 300px aside.
   */
  const stepList = () => {
    const max = s.prog[Ep.num] || 1;
    return STEPS.map((x) => {
      const now = x.n === step;
      const reached = x.n <= max;
      const done = reached && !now;
      return (
        <Fragment key={x.n}>
          {x.group ? (
            <div class="lbl" style={{ padding: '14px 4px 6px' }}>
              {x.group}
            </div>
          ) : null}
          <button
            type="button"
            class={`steprow ${now ? 'now' : done ? 'done' : reached ? '' : 'locked'}`}
            disabled={!reached}
            aria-current={now ? 'step' : undefined}
            onClick={reached ? tap(() => goStep(x.n)) : undefined}
          >
            <span class="n">{done ? <Icon name="check" size={14} /> : x.n}</span>
            <span class="grow" style={{ minWidth: '0' }}>
              <span class="h3" style={{ display: 'block', fontSize: '1rem' }}>
                {x.name}
                {done ? <span class="pl-sr"> · Feito</span> : null}
              </span>
              <span class="sm pl-stsub" style={{ display: 'block' }}>
                {x.pt}
              </span>
              {now ? (
                <span class="xs pl-here" style={{ display: 'block', fontWeight: '800', color: 'var(--orange)' }}>
                  Você está aqui
                </span>
              ) : null}
            </span>
            {!reached ? <span class="pl-stpts">+10</span> : null}
          </button>
        </Fragment>
      );
    });
  };

  const lock = gate(Ep, s, step);
  const nx = STEPS[step];
  const head = (
    <div class="player-head">
      <div class="row" style={{ '--gap': '10px' }}>
        <button type="button" class="iconbtn" onClick={tap(close)} aria-label="Fechar">
          <Icon name="close" size={20} />
        </button>
        <div class="grow tc">
          <div class="lbl" style={{ fontSize: '.72rem' }}>
            {`Episódio ${Ep.num} · etapa ${step} de ${STEP.LAST}`}
          </div>
          <div class="h3">{Ep.title}</div>
        </div>
        <button type="button" class="iconbtn" onClick={tap(sheet)} aria-label="Mapa">
          <Icon name="list" size={20} />
        </button>
      </div>
      <button
        type="button"
        onClick={tap(sheet)}
        class="stack"
        style={{ '--gap': '8px', textAlign: 'left', width: '100%' }}
      >
        <Segs cur={step} reached={prog} total={STEPS.length} />
        <span class="row base" style={{ '--gap': '8px' }}>
          <span class="num" style={{ color: 'var(--orange)' }}>
            {pad2(step)}
          </span>
          <span class="h3">{cur?.name}</span>
          <span class="sm grow" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {cur?.pt}
          </span>
          <span class="xs" style={{ fontWeight: '800', color: 'var(--blue)' }}>
            Mapa
          </span>
        </span>
      </button>
    </div>
  );
  const foot = (
    <div class="player-foot">
      <button
        type="button"
        class="btn prev"
        onClick={step > 1 ? tap(() => setStep(step - 1)) : undefined}
        aria-label="Anterior"
        disabled={step <= 1}
      >
        <Icon name="back" size={22} />
      </button>
      <button
        type="button"
        class="btn next"
        disabled={!!lock || P.finishing}
        aria-busy={P.finishing || undefined}
        onClick={lock || P.finishing ? undefined : tap(next)}
      >
        <span style={{ minWidth: '0' }}>
          <span class="kicker">
            {s.settings.free ? 'Modo Dev · ' : ''}
            {lock ||
              (step === STEP.LAST
                ? P.finishing
                  ? 'Concluindo…'
                  : 'Última etapa · +40 pontos'
                : `Próxima · ${pad2(step + 1)} · +10`)}
          </span>
          <span style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {step === STEP.LAST ? 'Concluir episódio' : nx?.name}
          </span>
        </span>
        <Icon name={lock ? 'lock' : 'next'} size={22} />
      </button>
    </div>
  );
  const main = (
    <>
      {head}
      {part.dock ? (
        <div class="player-dock">
          {/* Desktop: the dock's content lines up with the 760px column the step body scrolls in. */}
          <div class="pl-dockin">{part.dock}</div>
        </div>
      ) : null}
      <div class="scroll" id="pl-scroll" ref={scrollRef}>
        <div class="wrap" style={{ '--wrap': '760px', paddingTop: '16px' }}>
          <div class={`stack enter pl-body pl-s${step}`} style={{ '--gap': '16px' }}>
            {part.body}
          </div>
        </div>
      </div>
      {foot}
    </>
  );

  return (
    <>
      {desk ? (
        <div class="pl-scr" style={{ display: 'flex', flex: '1', minHeight: '0' }}>
          <aside
            class="pl-side"
            style={{
              width: '300px',
              flex: 'none',
              background: '#fff',
              borderRight: '1.5px solid var(--line)',
              padding: '18px 16px',
              overflowY: 'auto',
            }}
          >
            <button type="button" class="btn link" onClick={tap(close)} style={{ justifyContent: 'flex-start' }}>
              <Icon name="back" size={18} />
              <span>Voltar para Hoje</span>
            </button>
            <div class="h2 mt8">Episódio {pad2(Ep.num)}</div>
            <p class="sm mt8">{Ep.title}</p>
            <div class="mt12">{stepList()}</div>
          </aside>
          <div class="view">{main}</div>
        </div>
      ) : (
        // display: contents: the head, dock, scroll and foot stay flex items of the view, as before.
        <div class="pl-scr" style={{ display: 'contents' }}>
          {main}
        </div>
      )}
      {feedback ? (
        <StepFeedback
          episodeNum={Ep.num}
          step={step}
          stepName={cur?.name ?? ''}
          save={(id, body) => serial(() => submitStepFeedback(id, body))}
          onCancel={() => setFeedback(null)}
          onContinue={() => {
            if (P.dead) return;
            setFeedback(null);
            feedback.resume();
          }}
        />
      ) : P.sheet ? (
        <Overlay>
          <div class="overlay">
            {/* biome-ignore lint/a11y/noStaticElementInteractions: the scrim mirrors the close button for pointer users */}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: the sheet's close button is the keyboard path */}
            <div class="scrim" onClick={tap(sheet)} />
            <div class="sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-label={`Mapa do episódio ${Ep.num}`}>
              <div class="grab" />
              <div class="row between top">
                <div>
                  <div class="lbl">Mapa do episódio {Ep.num}</div>
                  <div class="h2 mt4">{Ep.title}</div>
                </div>
                <button type="button" class="iconbtn" ref={sheetClose} onClick={tap(sheet)} aria-label="Fechar">
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div class="mt8">{stepList()}</div>
            </div>
          </div>
        </Overlay>
      ) : part.modal ? (
        <Overlay>{part.modal}</Overlay>
      ) : null}
    </>
  );
}
