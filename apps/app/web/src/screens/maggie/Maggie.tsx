// Mic: conversa com o assistente escolhido (Maggie, Robert, Becky, Zach ou Barbara), com avatar em
// vídeo, voz, retorno a cada fala e relatório no fim. Port de prototipo/js/screens/
// maggie.js (mesmo DOM, classes e textos). A conversa é uma sessão do servidor (POST
// /api/mic/sessions → /api/tutor → /end); quando o servidor não responde, o cérebro demo do cliente
// segue a cena e as falas locais vão junto no /end. A rota continua #/maggie.
import type { Bilingual, Catalog } from '@tie/shared/content/schema';
import type { Feedback, PronounceResult, PronTip } from '@tie/shared/contracts/ai';
import { meApi } from '@tie/shared/contracts/me';
import {
  AGENT_CLIENT_VERSION,
  type AgentStartRes,
  type ClientTurn,
  micApi,
  type StartSessionRes,
} from '@tie/shared/contracts/mic';
import { norm } from '@tie/shared/domain/norm';
import { defaults, missions, tutorContext } from '@tie/shared/domain/personalize';
import { ApiError } from '@tie/shared/errors';
import type { MicSession } from '@tie/shared/state';
import { activator, assistInitials, Btn, Icon, Stage, toast } from '@tie/ui';
import { type ComponentChildren, Fragment } from 'preact';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { call, errorMessage } from '../../api';
import { hint as aiHint, aiOnline, pronounce as aiPronounce, tutor as aiTutor } from '../../core/aiClient';
import {
  type AgentCall,
  agentSupported,
  closeMicrophone,
  connectAgent,
  openMicrophone,
  primeAgentAudio,
  releaseAgentAudio,
} from '../../core/elevenAgent';
import { sfx } from '../../core/sound';
import * as speech from '../../core/speech';
import { type ScreenProps, useChrome } from '../../frame';
import { go } from '../../router';
import { layoutOf } from '../../shell';
import { addCards, endMicSession, send as sendAction } from '../../store/actions';
import { catalog, catalogImage, loadCatalog } from '../../store/content';
import { set, state } from '../../store/state';
import { AiBadge } from '../../ui-blocks/chrome';
import { MicAvatar } from './Avatar3D';
import {
  agentModes,
  assistant,
  fmt,
  isLocalSession,
  LOCAL_PREFIX,
  mission,
  modeCard,
  noteSessionAward,
  of,
  putSession,
  sessionTitle,
  syncAwardFromServer,
  The,
  the,
  uid,
  usableExtras,
} from './data';
import './maggie.css';

type Mode = 'livre' | 'missao' | 'pronuncia' | 'extra';
/**
 * PROD (spec 05 "Mic: only Conversa livre"): the modes the learner can start. Product decision: only the
 * free conversation. The server and this screen still know the other three; listing them here brings
 * them (and the mode picker) back.
 */
const MODES: readonly Mode[] = ['livre'];

/** Uma fala do transcript. `local`: produzida no cliente, vai como turno no /end. */
type Turn =
  | { who: 'her'; en: string; pt: string; words: Bilingual[]; local?: boolean }
  | { who: 'me'; en: string; fb?: Feedback | null; pron?: PronTip[]; local?: boolean }
  | { who: 'coach'; said: string; hintEn: string; hintPt: string };

interface Last {
  mood: string;
  hint_en: string;
  hint_pt: string;
}

interface Session {
  stage: 'lobby' | 'call';
  mode: Mode;
  mission: string;
  extraId: string;
  /** Sessão do servidor; null roda tudo no cliente (sem conexão ao começar). */
  id: string | null;
  turns: Turn[];
  turn: number;
  busy: boolean;
  listening: boolean;
  interim: string;
  subsPt: boolean;
  hands: boolean;
  secStart: number;
  last: Last | null;
  pronIdx: number;
  pronState: 'idle' | 'rec' | 'busy';
  pronRes: PronounceResult | null;
  stopper: (() => void) | null;
  /** O aviso de que a prática do modo demo pontua no fim já apareceu nesta conversa. */
  demoNote: boolean;
  ended: boolean;
  ending: boolean;
  speaking: boolean;
  mood: string;
  typed: string;
  q: string;
  /**
   * PROD (spec 05 "Mic avatar per assistant"): the assistant's ElevenLabs agent holds this call. It
   * listens all the time (the mic button only mutes it) and its lines are client turns of the /end.
   */
  agent: AgentCall | null;
  muted: boolean;
}

// Estado da conversa, como o M do protótipo: vive enquanto a tela está montada.
let M: Session | null = null;
let listener: { stop(): void } | null = null;
let rerender: () => void = () => {};
/** A última nota da pronúncia já trazida à vista (o cartão rola até ela uma vez só). */
let shownRes: PronounceResult | null = null;
const re = () => rerender();

const S = () => state.value;
const C = (): Catalog | null => catalog.value;

function newSession(c: Catalog, q: Readonly<Record<string, string>>): Session {
  const s = S();
  const mode: Mode = MODES.includes(q.modo as Mode) ? (q.modo as Mode) : 'livre';
  const mine = s.profile ? missions(s.profile, c) : [];
  const extras = usableExtras(c, s);
  // Um link velho (cena ou Extra que não existe mais) cai na escolha padrão, nunca numa cena vazia.
  const knownMission = (k: string | null | undefined) => !!k && c.mic.missions.some((x) => x.k === k);
  const usableExtra = (id: string | null | undefined) => !!id && extras.some((x) => x.id === id);
  const pickMission = [q.m, mine[0]?.k, c.mic.missions[0]?.k].find(knownMission);
  const pickExtra = [q.x, s.extras.lastId, extras[0]?.id].find(usableExtra);
  return {
    stage: 'lobby',
    mode,
    mission: pickMission || 'gente',
    extraId: pickExtra || 'woods-and-beans',
    id: null,
    turns: [],
    turn: 0,
    busy: false,
    listening: false,
    interim: '',
    subsPt: true,
    hands: false,
    secStart: 0,
    last: null,
    pronIdx: 0,
    pronState: 'idle',
    pronRes: null,
    stopper: null,
    demoNote: false,
    ended: false,
    ending: false,
    speaking: false,
    mood: 'happy',
    typed: '',
    q: JSON.stringify(q),
    agent: null,
    muted: false,
  };
}

/** Sessão para o cérebro demo e para /api/tutor. */
function sessFor(c: Catalog, m: Session) {
  const A = assistant(c);
  const p = S().profile;
  return {
    id: m.id,
    mode: m.mode,
    mission: m.mission,
    extraId: m.extraId,
    ctxFormats: p?.formats ?? [],
    name: p?.name ?? '',
    aName: A.name,
    aThe: the(A),
    turn: m.turn,
  };
}

function stopListening(): void {
  if (listener) {
    listener.stop();
    listener = null;
  }
  if (M) {
    M.listening = false;
    M.interim = '';
  }
}

function hangup(): void {
  stopListening();
  speech.stop();
  void endAgent();
  if (M) M.speaking = false;
}

// ---------- ElevenLabs agent (PROD, spec 05 "Mic avatar per assistant") ----------

let agentTimer: ReturnType<typeof setTimeout> | undefined;

/** Hangs up the session's agent call; resolves once the socket closed. */
function endAgent(m: Session | null = M): Promise<void> {
  const a = m?.agent;
  if (!m || !a) return Promise.resolve();
  m.agent = null;
  clearTimeout(agentTimer);
  speech.emitSpeechEnd();
  return a.end();
}

/** Agent voice loudness → a mouth shape for the 3D avatar (the same flap the browser voice gives). */
const mouthOf = (v: number): speech.Viseme =>
  v > 0.3 ? 'a' : v > 0.16 ? 'e' : v > 0.06 ? 'o' : v > 0.02 ? 'm' : 'rest';

/**
 * Moves the call to the assistant's ElevenLabs agent: microphone first (a refusal spends nothing), then
 * the signed URL (the server reserves the quota), then the socket. false: the call goes on with our
 * tutor, as before.
 */
async function startAgent(m: Session): Promise<boolean> {
  let stream: MediaStream | null = null;
  try {
    stream = await openMicrophone();
  } catch {
    releaseAgentAudio();
    if (M === m) toast('Libere o microfone para conversar por voz ao vivo. Seguimos com a conversa por texto.');
    return false;
  }
  if (M !== m || !m.id) {
    closeMicrophone(stream);
    releaseAgentAudio();
    return M !== m;
  }
  let res: AgentStartRes;
  try {
    res = await call(micApi.agent, { params: { id: m.id }, body: { client: AGENT_CLIENT_VERSION } });
  } catch (err) {
    closeMicrophone(stream);
    releaseAgentAudio();
    if (err instanceof ApiError && err.code === 'quota_exceeded') toast(errorMessage(err));
    return M !== m;
  }
  if (M !== m) {
    closeMicrophone(stream);
    releaseAgentAudio();
    return true;
  }
  // The clock at the top counts down from what was left before this call's reservation.
  set((st) => ({ maggie: { ...st.maggie, secLeft: res.quotaLeftS + res.maxSecs } }));
  let agent: AgentCall;
  try {
    agent = await connectAgent(
      { url: res.signedUrl, variables: res.dynamicVariables, stream },
      {
        onUser: (text) => {
          if (M !== m) return;
          m.turns.push({ who: 'me', en: text, local: true });
          re();
        },
        onAgent: (text) => {
          if (M !== m) return;
          m.turns.push({ who: 'her', en: text, pt: '', words: [], local: true });
          re();
        },
        onAgentCorrection: (original, corrected) => {
          if (M !== m || !corrected) return;
          for (let i = m.turns.length - 1; i >= 0; i--) {
            const t = m.turns[i];
            if (t?.who === 'her' && t.en === original) {
              t.en = corrected;
              re();
              return;
            }
          }
        },
        onSpeaking: (on) => {
          if (M !== m) return;
          m.speaking = on;
          if (!on) speech.emitSpeechEnd();
          re();
        },
        onLevel: (v) => {
          if (M === m && m.speaking) speech.emitMouth(mouthOf(v));
        },
        onEnd: (reason) => {
          if (M !== m) return;
          m.agent = null;
          clearTimeout(agentTimer);
          m.speaking = false;
          m.ended = true;
          if (reason === 'error') toast('A ligação com a assistente caiu. Veja o relatório do que deu tempo.');
          re();
        },
      },
    );
  } catch {
    // The reservation is settled by the server (/end): a call that never connected costs nothing.
    closeMicrophone(stream);
    if (M === m) toast('A conversa por voz não conectou. Seguimos no modo normal.');
    return M !== m;
  }
  if (M !== m) {
    void agent.end();
    return true;
  }
  m.agent = agent;
  m.muted = false;
  m.busy = false;
  agentTimer = setTimeout(() => {
    if (M !== m || !m.agent) return;
    void endAgent(m);
    m.ended = true;
    toast('O tempo desta conversa acabou.');
    re();
  }, res.maxSecs * 1000);
  re();
  return true;
}

/** maggieSays: fala em inglês com a voz do assistente; no modo mãos livres o microfone liga depois. */
let sayTurn = 0;
function maggieSays(en: string, opt: { rate?: number } = {}): Promise<void> {
  const c = C();
  if (!M || !c) return Promise.resolve();
  const mine = ++sayTurn;
  M.speaking = true;
  re();
  return speech.say(en, { who: assistant(c).name, hd: true, ...opt }).then(() => {
    // Uma fala anterior cortada por esta termina depois que esta começou: não desliga o avatar.
    if (!M || mine !== sayTurn) return;
    M.speaking = false;
    re();
    if (M.hands && M.stage === 'call' && !M.ended && M.mode !== 'pronuncia') startListening();
  });
}

function focusInput(): void {
  (document.getElementById('mg-input') as HTMLInputElement | null)?.focus();
}

/**
 * PROD (spec 05 "Mic hands-free keeps listening"): the browser recognizer gives up after a few seconds
 * of silence. In mãos livres the microphone starts again by itself (up to QUIET_RETRIES times in a
 * row) instead of switching off, so the learner can take their time to answer.
 */
const QUIET_RETRIES = 6;
let quietTries = 0;
let listenId = 0;

function startListening(auto = false): void {
  if (!M) return;
  if (!speech.canListen) {
    toast('Este navegador não reconhece fala. Digite a resposta.');
    focusInput();
    return;
  }
  if (!auto) quietTries = 0;
  speech.stop();
  const mine = ++listenId;
  M.speaking = false;
  M.listening = true;
  M.interim = '';
  if (!auto) sfx.rec();
  re();
  /** Silence: in mãos livres listen again; otherwise (or after too many tries) switch off. */
  const quiet = (): void => {
    const m = M;
    if (!m) return;
    stopListening();
    if (m.hands && m.stage === 'call' && !m.ended && !m.busy && quietTries < QUIET_RETRIES) {
      quietTries++;
      setTimeout(() => {
        if (M === m && mine === listenId && !m.listening && !m.busy && !m.ended && !m.speaking) startListening(true);
      }, 120);
    } else {
      toast('Não ouvi nada. Toque no microfone e fale perto do aparelho.');
    }
    re();
  };
  listener = speech.listen({
    onInterim: (t) => {
      if (!M || mine !== listenId) return;
      M.interim = t;
      re();
    },
    onFinal: (t) => {
      if (M && mine === listenId) {
        quietTries = 0;
        stopListening();
        void sendLine(t);
      }
    },
    onEnd: (t) => {
      if (mine !== listenId || !M?.listening) return;
      if (t) stopListening();
      else quiet();
      re();
    },
    onError: (e) => {
      if (!M || mine !== listenId || !M.listening) return;
      if (e === 'no-speech') return quiet();
      stopListening();
      if (e === 'not-allowed' || e === 'service-not-allowed')
        toast('O microfone está bloqueado. Libere nas permissões do navegador ou digite.');
      else if (e !== 'aborted') toast(`O reconhecimento de fala falhou (${e}). Digite a resposta.`);
      re();
    },
  });
}

// ---------- Ações (TIE.act.mg*) ----------

function mgBack(): void {
  if (history.length > 1) history.back();
  else go('inicio');
}

/** Troca de assistente (vale para as próximas conversas): o personagem se apresenta. */
function mgPick(k: string): void {
  const c = C();
  const p = S().profile;
  if (M?.stage !== 'lobby' || !c || !p) return;
  const next = assistant(c, k).k;
  void sendAction(
    meApi.profile,
    { body: { assistant: next } },
    {
      optimistic: (s) => (s.profile ? { profile: { ...s.profile, assistant: next } } : undefined),
      apply: (r) => ({ profile: r.profile }),
    },
  );
  speech.stop();
  re();
  setTimeout(() => {
    const cc = C();
    if (M && cc) void maggieSays(assistant(cc).hello.en);
  }, 300);
}

function setMode(k: Mode): void {
  if (!M) return;
  M.mode = k;
  re();
}

function mgSubs(): void {
  if (!M) return;
  M.subsPt = !M.subsPt;
  re();
}

function mgHands(): void {
  const c = C();
  if (!M || !c) return;
  M.hands = !M.hands;
  toast(
    M.hands
      ? `Mãos livres: depois de cada fala ${of(assistant(c))} o microfone liga sozinho.`
      : 'Mãos livres desligado.',
  );
  re();
}

/** Erros em que a conversa segue no cliente (rede, servidor fora, limite): o resto volta ao lobby. */
const runsLocally = (err: unknown): boolean =>
  !(err instanceof ApiError) || err.code === 'internal' || err.code === 'rate_limited' || err.code === 'quota_exceeded';

async function mgCall(): Promise<void> {
  const c = C();
  const m = M;
  if (!m || !c || m.stage !== 'lobby' || m.busy) return;
  const A = assistant(c);
  // The assistant's ElevenLabs agent holds this mode's conversation when it can: the audio is set up
  // inside this tap (iOS), before any await.
  const viaAgent = agentModes(A).includes(m.mode) && aiOnline.value && agentSupported();
  if (viaAgent) primeAgentAudio();
  m.stage = 'call';
  m.secStart = Date.now();
  m.turns = [];
  m.turn = 0;
  m.busy = m.mode !== 'pronuncia';
  if (m.mode === 'pronuncia') {
    m.pronIdx = 0;
    m.pronRes = null;
    setTimeout(() => {
      if (M === m)
        void maggieSays(
          `Hi, ${S().profile?.name ?? ''}. Let’s practice some tricky sounds. Listen first, then say it.`,
        );
    }, 500);
  }
  re();

  let started: StartSessionRes | null = null;
  try {
    started = await call(micApi.start, {
      body: {
        assistant: A.k,
        mode: m.mode,
        ...(m.mode === 'missao' ? { mission: m.mission } : {}),
        ...(m.mode === 'extra' ? { extraId: m.extraId } : {}),
      },
    });
  } catch (err) {
    if (M !== m) return;
    if (!runsLocally(err)) {
      // Missão ou Extra que o servidor recusou (plano, conteúdo): volta para o lobby com o motivo.
      if (viaAgent) releaseAgentAudio();
      hangup();
      m.stage = 'lobby';
      m.busy = false;
      toast(errorMessage(err));
      re();
      return;
    }
  }
  if (M !== m) return;
  if (started) {
    m.id = started.id;
    // Sem IA o servidor responde 0 (nada é cobrado): os minutos do plano continuam os mesmos.
    const left = started.quotaLeftS;
    if (left > 0 || aiOnline.value) set((st) => ({ maggie: { ...st.maggie, secLeft: left } }));
  }
  if (m.mode === 'pronuncia') return;
  if (viaAgent) {
    // A conversa vai para o agente; se ele não conectar, segue com o nosso tutor, como antes.
    if (started && started.quotaLeftS > 0 && (await startAgent(m))) return;
    releaseAgentAudio();
    if (M !== m) return;
  }

  let o = started?.opener;
  if (!o) {
    const [d, cat] = await Promise.all([import('@tie/shared/demo/index'), loadCatalog()]);
    if (M !== m) return;
    o = d.opener(sessFor(cat, m), { mic: cat.mic, extras: cat.extras });
  }
  m.busy = false;
  m.turns.push({
    who: 'her',
    en: o.reply_en,
    pt: o.reply_pt,
    words: o.words.map((w) => ({ en: w.en, pt: w.pt })),
    local: !started,
  });
  m.last = { mood: o.mood || 'happy', hint_en: o.hint_en, hint_pt: o.hint_pt };
  m.mood = 'happy';
  re();
  setTimeout(() => {
    if (M === m) void maggieSays(o.reply_en);
  }, 500);
}

function mgMic(): void {
  if (!M || M.busy || M.ended) return;
  if (M.agent) {
    // O agente escuta o tempo todo: o botão só silencia o microfone.
    M.muted = !M.muted;
    M.agent.setMuted(M.muted);
    re();
    return;
  }
  if (M.listening) {
    stopListening();
    re();
    return;
  }
  startListening();
}

function mgSend(): void {
  if (!M) return;
  const t = M.typed.trim();
  if (!t || M.busy || M.ended) return;
  M.typed = '';
  if (M.agent) {
    M.turns.push({ who: 'me', en: t, local: true });
    M.agent.sendText(t);
    re();
    return;
  }
  void sendLine(t);
}

async function sendLine(text: string): Promise<void> {
  const c = C();
  const m = M;
  if (!m || !c || m.stage !== 'call') return;
  const me: Extract<Turn, { who: 'me' }> = { who: 'me', en: text };
  m.turns.push(me);
  m.busy = true;
  m.mood = 'thinking';
  re();
  const r = await aiTutor(sessFor(c, m), text);
  if (M !== m) return;
  me.fb = r.feedback;
  me.pron = r.pron_watch || [];
  me.local = r.local;
  m.turn++;
  m.busy = false;
  m.last = { mood: r.mood, hint_en: r.hint_en, hint_pt: r.hint_pt };
  // O prêmio maggie_turn de uma resposta do servidor já tocou em aiClient.tutor.
  m.turns.push({ who: 'her', en: r.reply_en, pt: r.reply_pt, words: r.new_words || [], local: r.local });
  m.mood = r.mood || 'happy';
  if (r.end || m.turn >= 9) m.ended = true;
  re();
  void maggieSays(r.reply_en);
}

const lastHer = (m: Session) => m.turns.filter((t): t is Extract<Turn, { who: 'her' }> => t.who === 'her').at(-1);

function mgHelp(en: string): void {
  const c = C();
  if (!M || !c) return;
  const h = c.mic.help.find((x) => x.en === en);
  const last = lastHer(M);
  if (!h || !last || M.busy) return;
  if (M.agent) {
    // "Slowly, please." / "Sorry?" vão para o agente como uma fala sua: ele mesmo repete.
    M.turns.push({ who: 'me', en: h.en, local: true });
    M.agent.sendText(h.en);
    re();
    return;
  }
  M.turns.push({ who: 'me', en: h.en, local: true });
  M.turns.push({ who: 'her', en: last.en, pt: last.pt, words: [], local: true });
  re();
  void maggieSays(last.en, { rate: en === 'Slowly, please.' ? 0.7 : 0.85 });
}

async function mgCoach(): Promise<void> {
  const c = C();
  const m = M;
  if (!m || !c) return;
  const last = lastHer(m);
  if (!last) return;
  const h = m.last?.hint_en ? { en: m.last.hint_en, pt: m.last.hint_pt } : await aiHint(last.en);
  if (M !== m) return;
  m.turns.push({ who: 'coach', said: last.pt, hintEn: h.en, hintPt: h.pt });
  re();
}

function mgHint(): void {
  const h = M?.last;
  if (!M || !h?.hint_en) return;
  M.typed = h.hint_en;
  re();
  focusInput();
  toast(`Dica: ${h.hint_pt}`);
}

async function mgWord(i: number, en: string): Promise<void> {
  const c = C();
  const t = M?.turns[i];
  if (!c || !t || t.who !== 'her') return;
  const w = t.words.find((x) => x.en === en);
  if (!w) return;
  const key = norm(w.en);
  if (S().deck.some((d) => norm(d.en) === key)) {
    toast('Já está nos seus Cards.');
    return;
  }
  const r = await addCards([{ en: w.en, pt: w.pt, scene: `Mic · ${assistant(c).name}` }], 'mic');
  if (!r) return;
  toast(r.added ? `Levei “${w.en}” para os Cards.` : 'Já está nos seus Cards.');
}

function mgPronHear(): void {
  const c = C();
  const it = M && c?.mic.pron[M.pronIdx];
  if (it) void maggieSays(it.en, { rate: 0.85 });
}

function mgPronNav(d: number): void {
  const c = C();
  if (!M || !c) return;
  const n = c.mic.pron.length;
  M.pronIdx = Math.max(0, Math.min(n - 1, M.pronIdx + d));
  M.pronRes = null;
  M.pronState = 'idle';
  re();
  const it = c.mic.pron[M.pronIdx];
  if (it) void maggieSays(it.en, { rate: 0.85 });
}

async function mgPronRec(): Promise<void> {
  const c = C();
  const m = M;
  if (!m || !c) return;
  const it = c.mic.pron[m.pronIdx];
  if (!it) return;
  if (m.pronState === 'rec') {
    m.stopper?.();
    return;
  }
  if (m.pronState === 'busy') return;
  let rec: Awaited<ReturnType<typeof speech.record>> | null = null;
  let heard = '';
  let lis: { stop(): void } | null = null;
  // VAD: a silêncio depois da fala encerra a gravação sozinho (ligado ao stopper abaixo).
  let quiet = () => {};
  if (speech.canRecord) {
    try {
      rec = await speech.record({ maxMs: 7000, onSilence: () => quiet() });
    } catch {
      rec = null;
    }
  }
  if (M !== m) {
    void rec?.stop();
    return;
  }
  if (!rec) toast('Sem microfone: a nota fica estimada.');
  speech.stop();
  sfx.rec();
  m.pronState = 'rec';
  m.pronRes = null;
  re();
  if (rec && speech.canListen)
    lis = speech.listen({
      onInterim: (t) => {
        heard = t;
      },
      onFinal: (t) => {
        heard = t;
      },
    });
  m.stopper = async () => {
    m.stopper = null;
    lis?.stop();
    m.pronState = 'busy';
    re();
    const out = rec ? await rec.stop() : { b64: '' };
    const r = await aiPronounce(out.b64, it.en, { heard, ...(m.id ? { sessionId: m.id } : {}) });
    if (M !== m) return;
    m.pronRes = r;
    m.pronState = 'idle';
    const good = r.score >= 8;
    const said = r.heard || heard;
    const demoTry = r.source !== 'ia';
    m.turns.push({
      who: 'me',
      // Como no protótipo (r.heard || heard || it.en): toda tentativa conta como uma fala sua.
      en: said || it.en,
      fb: {
        status: good ? 'certo' : 'ajuste',
        original: r.heard || '',
        corrected: good ? '' : it.en,
        explain_pt: r.praise_pt,
        cat: 'Pronúncia',
      },
      pron: (r.issues || []).map((x) => ({ word: x.word, tip_pt: x.tip_pt })),
      // A IA do servidor já guardou a tentativa na sessão; a do modo demo vai inteira no /end, mesmo
      // sem microfone (a frase-alvo no lugar do que foi ouvido), e o relatório conta essa fala.
      local: demoTry,
    });
    re();
    if (!demoTry) {
      // Com a IA, o servidor pontua a tentativa (maggie_turn): os efeitos tocam a partir do resumo.
      if (m.id) void syncAwardFromServer(15);
    } else if (m.id && !m.demoNote) {
      // Tentativa do modo demo: o servidor não confirma a nota, então não há maggie_turn por frase
      // (spec 04: turnos do cliente nunca pontuam sozinhos). O tempo de prática de cada tentativa
      // entra no fim, no prêmio maggie_session do /end (maggieSec por fala). Avisa uma vez.
      m.demoNote = true;
      toast('Modo demo: cada frase não pontua sozinha. Os pontos da conversa vêm quando você encerrar.');
    }
  };
  const auto = () => {
    if (M === m && m.pronState === 'rec') m.stopper?.();
  };
  // Para no silêncio depois da fala (VAD); o timer é só o limite de uma gravação que nunca silencia.
  quiet = auto;
  setTimeout(auto, rec ? 7000 : 1500);
}

/** Turnos feitos no cliente (modo demo, ajudas) que o /end acrescenta à sessão do servidor. */
function clientTurns(m: Session): ClientTurn[] {
  return m.turns.flatMap((t): ClientTurn[] => {
    if (t.who === 'coach' || !t.local || !t.en.trim()) return [];
    if (t.who === 'her') return [{ who: 'her', en: t.en, pt: t.pt, words: t.words }];
    return [{ who: 'me', en: t.en, fb: t.fb ?? null, pron: t.pron ?? [] }];
  });
}

/** finish(): fecha a sessão no servidor (ou guarda a local) e devolve o id do relatório. */
async function finish(c: Catalog, m: Session): Promise<string> {
  const secs = m.secStart ? Math.round((Date.now() - m.secStart) / 1000) : 0;
  const A = assistant(c);
  const local = (id: string): MicSession => ({
    id,
    at: m.secStart || Date.now(),
    assistant: A.k,
    mode: m.mode,
    mission: m.mode === 'missao' ? m.mission : null,
    extraId: m.mode === 'extra' ? m.extraId : null,
    secs,
    turns: m.turns.flatMap((t) =>
      t.who === 'coach'
        ? []
        : [
            t.who === 'her'
              ? { who: 'her' as const, en: t.en, pt: t.pt, fb: null, pron: [], words: t.words }
              : { who: 'me' as const, en: t.en, pt: '', fb: t.fb ?? null, pron: t.pron ?? [], words: [] },
          ],
    ),
    report: null,
  });
  if (m.id && !isLocalSession(m.id)) {
    const r = await endMicSession(m.id, clientTurns(m));
    if (r) {
      noteSessionAward(r.session.id, r.award);
      return r.session.id;
    }
    // Sem resposta: o relatório sai do que está na tela (modo demo), sem pontos confirmados.
    noteSessionAward(m.id, null);
    putSession(local(m.id));
    return m.id;
  }
  const sess = local(LOCAL_PREFIX + uid());
  putSession(sess);
  return sess.id;
}

async function mgEnd(): Promise<void> {
  const c = C();
  const m = M;
  if (!m || !c || m.stage !== 'call' || m.ending) return;
  // The agent's call is closed before /end, so ElevenLabs already has its length to bill.
  const agentDone = endAgent(m);
  hangup();
  m.ending = true;
  re();
  await agentDone;
  const id = await finish(c, m);
  if (M === m) M = null;
  go(`maggie/relatorio/${id}`);
}

/** leave(): sair no meio da conversa ainda guarda a sessão quando houve fala. */
function leave(): void {
  const c = C();
  const m = M;
  hangup();
  M = null;
  if (m && c && m.stage === 'call' && !m.ending && m.turns.length > 1) void finish(c, m);
}

// ---------- Render ----------

const minutesLeft = (m: Session): number =>
  Math.max(0, Math.round((S().maggie.secLeft - (Date.now() - m.secStart) / 1000) / 60));

/** Texto corrido no fundo navy: um pouco maior e mais claro que o .xs, para ler sem esforço. */
const READ = { color: '#DCE4F2', fontSize: '.875rem', lineHeight: '1.5' } as const;

// As partes da tela são funções de render, não componentes: a sessão M é mutada no lugar, e o
// @preact/signals pula o re-render de um componente que lê signals quando as props não mudam.
function MicStage(c: Catalog, m: Session) {
  const A = assistant(c);
  const on = m.stage === 'call';
  const last = lastHer(m);
  const talking = m.speaking;
  // Uma gravação do modo pronúncia também é escuta (av.listening(true) do mgPronRec do protótipo).
  // Com o agente ElevenLabs, o microfone fica aberto enquanto ele não fala (e não está silenciado).
  const hearing = m.listening || m.pronState === 'rec' || (!!m.agent && !m.muted && !m.speaking);
  // Na conversa o palco diz o que está acontecendo (ouvindo, pensando, falando) e ganha um anel da
  // mesma cor (maggie.css): laranja ouvindo você, verde enquanto o assistente fala.
  const status = on
    ? hearing
      ? 'Ouvindo você'
      : m.busy
        ? 'Pensando'
        : talking
          ? `${A.name} falando`
          : 'Ao vivo'
    : A.full;
  return (
    <Stage
      id="av-live"
      bg={catalogImage('bg/maggie-set')}
      status={status}
      listening={hearing}
      cls={on ? (hearing ? 'mg-hearing' : talking ? 'mg-talking' : m.busy ? 'mg-busy' : '') : ''}
    >
      {on && last ? (
        <div class="caption">
          <span class="en">{last.en}</span>
          {m.subsPt ? (
            <span class="ptl">
              <span>{last.pt}</span>
            </span>
          ) : null}
        </div>
      ) : null}
      <MicAvatar key={A.k} a={A} talking={talking} mood={m.mood} />
    </Stage>
  );
}

/**
 * C.assistPicker com as mesmas classes (.assist-row / .assist), em grade: as cinco opções sempre à
 * vista, sem cartão cortado na borda: rosto e nome, todos do mesmo tamanho. O estilo (a.tag) do
 * escolhido vira um selo na linha de apresentação logo abaixo da grade.
 */
function AssistGrid(c: Catalog, cur: string, desk: boolean) {
  const size = desk ? 64 : 54;
  return (
    <div
      class="assist-row"
      role="radiogroup"
      aria-label="Seu assistente"
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${c.assistants.length}, minmax(0, 1fr))`,
        gap: desk ? '10px' : '2px',
        overflow: 'visible',
        padding: desk ? '2px' : '4px 0 2px',
      }}
    >
      {c.assistants.map((a) => {
        const vid = !!a.thumb && !!a.clips && Object.values(a.clips).some(Boolean);
        const on = a.k === cur;
        // Celular: cinco cartões não cabem com respiro na largura do aparelho. Cada opção vira o rosto
        // com o nome embaixo, sem caixa; a escolhida ganha um anel laranja em volta do rosto.
        // Desktop: o cartão .assist, sem o halo claro do .assist.on (o anel duplo branco e laranja).
        const ring = on
          ? { boxShadow: '0 0 0 2px var(--navy), 0 0 0 4.5px var(--orange)' }
          : { boxShadow: '0 0 0 1.5px var(--navy3)' };
        return (
          // biome-ignore lint/a11y/useSemanticElements: o radiogroup de botões do protótipo; o tie.css estiliza .assist.
          <button
            type="button"
            key={a.k}
            class={`assist${on ? ' on' : ''}`}
            role="radio"
            aria-checked={on ? 'true' : 'false'}
            style={
              desk
                ? {
                    maxWidth: 'none',
                    minWidth: '0',
                    justifyContent: 'flex-start',
                    padding: '12px 8px',
                    gap: '6px',
                    boxShadow: 'none',
                    ...(on ? { background: 'var(--navyD)' } : {}),
                  }
                : {
                    maxWidth: 'none',
                    minWidth: '0',
                    justifyContent: 'flex-start',
                    padding: '6px 0 4px',
                    gap: '8px',
                    background: 'transparent',
                    borderColor: 'transparent',
                    boxShadow: 'none',
                  }
            }
            onClick={activator(undefined, () => mgPick(a.k))}
          >
            {vid ? (
              <img
                src={a.thumb ?? ''}
                alt=""
                style={{ width: `${size}px`, height: `${size}px`, ...(desk ? {} : ring) }}
              />
            ) : (
              <span class="av-ini" style={{ '--s': `${size}px`, ...(desk ? {} : ring) }}>
                {assistInitials(a)}
              </span>
            )}
            <b
              style={
                desk
                  ? undefined
                  : { fontSize: '.86rem', lineHeight: '1.2', color: on ? '#fff' : 'var(--onNavy)', fontWeight: '800' }
              }
            >
              {a.name}
            </b>
            {/* O estilo (a.tag) aparece no selo sob a grade, para o escolhido; aqui só para leitores
                de tela: os cinco cartões ficam do mesmo tamanho, sem legenda quebrando em duas linhas. */}
            <span style={srOnly}>{` ${a.tag}`}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Lista de opções (cenas, Extras), texto à esquerda, sem borda serrilhada e sem pílula larga quase
 * vazia. Desktop: duas colunas de largura igual, todas as linhas da mesma altura. Celular: uma coluna
 * de linhas da largura toda, cada nome numa linha só, com o selo escrito ("seu objetivo") à direita.
 */
const optGrid = (desk: boolean) =>
  ({
    display: 'grid',
    gridTemplateColumns: desk ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)',
    ...(desk ? { gridAutoRows: '1fr' } : {}),
    gap: '8px',
  }) as const;
/**
 * "Designer de interiores · toca a Woods & Beans": a palavra antes de cada "·" e o próprio "·" ficam
 * juntos (nowrap), então a linha nunca começa com o ponto. O texto continua o mesmo.
 */
function glueDots(text: string): ComponentChildren {
  const parts = text.split(' · ');
  return parts.map((p, i) => {
    if (i === parts.length - 1) return p;
    const j = p.lastIndexOf(' ');
    return (
      <Fragment key={i}>
        {p.slice(0, j + 1)}
        <span style={{ whiteSpace: 'nowrap' }}>{`${p.slice(j + 1)} ·`}</span>{' '}
      </Fragment>
    );
  });
}

/** Texto só para leitores de tela (o tie.css não tem uma classe para isso). */
const srOnly = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
} as const;

/**
 * Selo redondo laranja com o ícone em branco que marca as opções com sufixo ("seu objetivo",
 * "visto"): o mesmo na legenda e dentro de cada opção, visível sobre o navy e sobre o chip branco.
 */
function TagBadge(icon: string, size: number) {
  return (
    <span
      aria-hidden="true"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        flex: 'none',
        borderRadius: '50%',
        background: 'var(--orange)',
        color: '#fff',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name={icon} size={Math.round(size * 0.62)} />
    </span>
  );
}

/**
 * Título de uma lista de opções. No desktop, quando há opções com sufixo ("seu objetivo", "visto"),
 * uma linha logo abaixo diz o que o selo dentro delas quer dizer; no celular o selo já vem escrito.
 */
function OptHead(title: string, legend: string | null, icon: string, desk: boolean) {
  if (!legend || !desk) return <div class="lbl">{title}</div>;
  return (
    <div class="stack" style={{ '--gap': '6px' }}>
      <div class="lbl">{title}</div>
      <span class="xs row" aria-hidden="true" style={{ ...READ, '--gap': '8px' }}>
        {TagBadge(icon, 18)}
        {legend}
      </span>
    </div>
  );
}

const optChip = (desk: boolean) =>
  ({
    position: 'relative',
    width: '100%',
    height: '100%',
    minWidth: '0',
    justifyContent: 'flex-start',
    alignItems: 'center',
    textAlign: 'left',
    borderRadius: '14px',
    padding: '10px 12px',
    fontSize: '.9rem',
    minHeight: desk ? '50px' : '46px',
    lineHeight: '1.25',
  }) as const;

/**
 * Chip do protótipo (.chip, aria-pressed, .ck). O sufixo ("· seu objetivo", "· visto") fica dentro
 * do chip, à direita: no desktop (duas colunas estreitas) só o selo, explicado na linha sob o título
 * da lista; no celular (linha da largura toda) o selo com o texto. O nome acessível traz o sufixo.
 */
function OptChip(
  label: string,
  suffix: string,
  icon: string,
  on: boolean,
  pick: () => void,
  key: string,
  desk: boolean,
) {
  const rest = suffix.replace(/^\s*·\s*/, '');
  const short = rest.replace(/^seu\s+/, '');
  const tag = !rest ? null : desk ? (
    <span style={{ marginLeft: 'auto', display: 'inline-flex', flex: 'none' }}>
      {TagBadge(icon, 20)}
      <span style={srOnly}>{` · ${rest}`}</span>
    </span>
  ) : (
    <span
      class="pill or"
      style={{ marginLeft: 'auto', flex: 'none', gap: '4px', padding: '3px 9px 3px 6px', fontSize: '.74rem' }}
    >
      <Icon name={icon} size={13} />
      {/* Visível só o essencial ("objetivo"), para o nome da cena caber numa linha; o leitor de tela
          ouve o sufixo inteiro ("· seu objetivo"). */}
      <span>
        <span style={srOnly}>{` · ${rest.slice(0, rest.length - short.length)}`}</span>
        {short}
      </span>
    </span>
  );
  return (
    <button
      type="button"
      key={key}
      class={`chip${on ? ' on' : ''}`}
      aria-pressed={on ? 'true' : 'false'}
      style={optChip(desk)}
      onClick={activator(undefined, pick)}
    >
      <span class="ck">{on ? <Icon name="check" size={12} /> : null}</span>
      <span style={{ minWidth: '0', flex: '0 1 auto', textWrap: 'balance' }}>{label}</span>
      {tag}
    </button>
  );
}

function Lobby(c: Catalog, m: Session, desk: boolean) {
  const modes = c.mic.modes.filter((x) => MODES.includes(x.k as Mode));
  /** One mode has nothing to pick. */
  const pickMode = modes.length > 1;
  const s = S();
  const p = s.profile;
  const A = assistant(c);
  const training = p ? defaults(p).training : false;
  const mine = p ? missions(p, c).map((x) => x.k) : [];
  let pickRow = null;
  if (m.mode === 'missao') {
    const order = mine.concat(c.mic.missions.map((x) => x.k).filter((k) => !mine.includes(k)));
    const cur = mission(c, m.mission);
    pickRow = (
      <div class="stack" style={{ '--gap': '8px' }}>
        {OptHead('Escolha a cena', mine.length ? 'Marca as cenas do seu objetivo.' : null, 'target', desk)}
        <div class="chips" style={optGrid(desk)}>
          {order.map((k) => {
            const x = mission(c, k);
            return x && x.k === k
              ? OptChip(
                  x.t,
                  mine.includes(k) ? ' · seu objetivo' : '',
                  'target',
                  m.mission === k,
                  () => {
                    m.mission = k;
                    re();
                  },
                  k,
                  desk,
                )
              : null;
          })}
        </div>
        {cur ? (
          <div class="card" style={{ padding: '14px' }}>
            <div class="xs" style={{ ...READ, textWrap: 'balance' }}>
              {The(A)} faz o papel de {cur.role}.
            </div>
            <div class="h3 mt4" style={{ color: '#fff', textWrap: 'pretty' }}>
              {cur.goal}
            </div>
          </div>
        ) : null}
      </div>
    );
  }
  if (m.mode === 'extra')
    pickRow = (
      <div class="stack" style={{ '--gap': '8px' }}>
        {OptHead(
          'Qual Extra você viu?',
          usableExtras(c, s).some((x) => s.extras.seen[x.id]) ? 'Marca os Extras que você já viu.' : null,
          'eye',
          desk,
        )}
        <div class="chips" style={optGrid(desk)}>
          {usableExtras(c, s).map((x) =>
            OptChip(
              x.title,
              s.extras.seen[x.id] ? ' · visto' : '',
              'eye',
              m.extraId === x.id,
              () => {
                m.extraId = x.id;
                re();
              },
              x.id,
              desk,
            ),
          )}
        </div>
      </div>
    );
  if (m.mode === 'livre') {
    const ctx = p ? tutorContext(p, c) : null;
    pickRow = (
      <div class="xs" style={READ}>
        {The(A)} puxa assunto a partir do que você curte:{' '}
        {(ctx ? ctx.formats.concat(ctx.genres).slice(0, 5).join(', ') : '') || 'o seu dia'}.
      </div>
    );
  }
  if (m.mode === 'pronuncia')
    pickRow = (
      <div class="xs" style={READ}>
        Seis frases com os sons que mais travam quem fala português.
      </div>
    );
  const limitMin = Math.round((s.maggie.limitSec || 3600) / 60);
  const start = (
    <>
      {pickRow}
      <Btn label="Começar a conversa · +30 pontos" icon="mic" cls="block" onClick={() => void mgCall()} />
      {Allowance(Math.round(s.maggie.secLeft / 60), limitMin, training)}
      {!speech.canListen ? (
        <div class="fb tip">
          Este navegador não reconhece fala. Você pode conversar digitando. Para falar, use o Chrome ou o Edge.
        </div>
      ) : null}
    </>
  );
  const setup = (
    <>
      <div class="stack" style={{ '--gap': '8px' }}>
        <div class="lbl">Seu assistente</div>
        {AssistGrid(c, A.k, desk)}
        {/* Quem é o escolhido: nome, o estilo dele num selo (o a.tag do cartão do protótipo) e a
            apresentação. */}
        {/* Duas linhas: o nome com o selo do estilo e, embaixo, a apresentação corrida (o "·" do papel
            fica preso à palavra de antes, nunca começando uma linha). */}
        <div class="xs" style={{ ...READ, paddingRight: desk ? '12px' : '0' }}>
          <span class="row" style={{ '--gap': '8px', flexWrap: 'wrap' }}>
            <b style={{ color: '#fff', fontSize: '.95rem' }}>{A.full}</b>{' '}
            <span
              style={{
                display: 'inline-block',
                padding: '1px 9px',
                borderRadius: '999px',
                background: 'var(--navy3)',
                color: '#FFD27A',
                fontWeight: '700',
                fontSize: '.8rem',
                lineHeight: '1.5',
                whiteSpace: 'nowrap',
              }}
            >
              {A.tag}
            </span>
          </span>{' '}
          <span style={{ display: 'block', marginTop: '4px', textWrap: 'pretty' }}>
            {glueDots(A.role)}. {A.style}
          </span>
        </div>
      </div>
      {/* Celular: a frase de cada modo não cabe numa meia largura sem quebrar em três linhas estreitas;
          os modos viram linhas da largura toda, o ícone num círculo à esquerda, o nome sobre a frase.
          Desktop: os modos vão para o topo da coluna da direita, numa faixa compacta (modeBar). */}
      {desk || !pickMode ? null : (
        <div class="modes" style={{ gridTemplateColumns: 'minmax(0, 1fr)', gap: '8px' }}>
          {modes.map((x) => (
            <button
              type="button"
              key={x.k}
              class={`mode${m.mode === x.k ? ' on' : ''}`}
              aria-pressed={m.mode === x.k ? 'true' : 'false'}
              style={{ minHeight: '0', padding: '12px 14px', gap: '12px', flexDirection: 'row', alignItems: 'center' }}
              onClick={activator(undefined, () => setMode(x.k))}
            >
              <span
                aria-hidden="true"
                style={{
                  width: '40px',
                  height: '40px',
                  flex: 'none',
                  borderRadius: '50%',
                  background: 'var(--navy3)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#FFD27A',
                }}
              >
                <Icon name={x.icon} size={20} />
              </span>
              <span class="stack" style={{ '--gap': '2px', minWidth: '0' }}>
                <span class="h3" style={{ fontSize: '1.02rem', lineHeight: '1.25' }}>
                  {x.t}
                </span>
                <span class="xs" style={{ ...READ, textWrap: 'balance', lineHeight: '1.4' }}>
                  {x.s}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
  // PROD (spec 05 "Mic lobby: modes on top"): no desktop, os modos numa faixa compacta no topo da
  // coluna da direita (eram quatro cartões altos sob o assistente). A frase de cada modo fica no title e
  // no nome acessível.
  const modeBar = (
    <fieldset class="mg-modebar">
      <legend style={srOnly}>Modo da conversa</legend>
      {modes.map((x) => (
        <button
          type="button"
          key={x.k}
          class={`mg-modeb${m.mode === x.k ? ' on' : ''}`}
          aria-pressed={m.mode === x.k ? 'true' : 'false'}
          title={x.s}
          onClick={activator(undefined, () => setMode(x.k))}
        >
          <Icon name={x.icon} size={16} />
          <span>{x.t}</span>
          <span style={srOnly}>{`: ${x.s}`}</span>
        </button>
      ))}
    </fieldset>
  );
  // No desktop a cena e o botão de começar vão para o topo da coluna da direita (à vista sem rolar),
  // e as frases de socorro ficam sob os modos, para as duas colunas terem a mesma altura.
  return {
    setup: (
      <div class="stack" style={{ '--gap': '16px', ...(desk ? { flex: '1 0 auto' } : {}) }}>
        {setup}
        {desk ? HelpCard(c) : start}
      </div>
    ),
    start: desk ? (
      <div class="stack" style={{ '--gap': '16px', padding: '18px 16px 4px' }}>
        {pickMode ? modeBar : null}
        {start}
      </div>
    ) : null,
  };
}

function FbChips(t: Extract<Turn, { who: 'me' }>) {
  const f = t.fb;
  if (!f) return null;
  const head =
    f.status === 'certo' ? (
      <>
        <Icon name="check" size={18} />
        <span>
          <b>Certo.</b> {f.explain_pt || ''}
        </span>
      </>
    ) : f.status === 'ajuste' ? (
      <>
        <Icon name="pen" size={18} />
        <span>
          <b>Ajuste</b>
          {f.corrected ? <span class="fix-line">{f.corrected}</span> : null}
          {f.explain_pt || ''}
          {f.tip_pt ? ` ${f.tip_pt}` : ''}
        </span>
      </>
    ) : (
      <>
        <Icon name="bulb" size={18} />
        <span>
          <b>Mais natural</b>
          {f.corrected ? <span class="fix-line">{f.corrected}</span> : null}
          {f.explain_pt || ''}
        </span>
      </>
    );
  return (
    <div class="fbrow">
      <div class={`fbchip ${f.status}`}>{head}</div>
      {(t.pron || []).map((p) => (
        <div key={p.word} class="fbchip natural">
          <Icon name="wave" size={18} />
          <span>
            <b>{p.word}</b> · {p.tip_pt}
          </span>
        </div>
      ))}
    </div>
  );
}

function Transcript(c: Catalog, m: Session) {
  const A = assistant(c);
  return (
    <div class="transcript" id="mg-tr">
      {m.turns.map((t, i) => {
        if (t.who === 'coach')
          return (
            <div key={i} class="card paper" style={{ alignSelf: 'stretch' }}>
              <div class="lbl or">Coach · em português</div>
              <p class="p mt4">
                {The(A)} disse: <b>{t.said}</b>
                <br />
                Você pode responder: <b>{t.hintEn}</b> <span class="sm">({t.hintPt})</span>
              </p>
            </div>
          );
        if (t.who === 'her')
          return (
            <div key={i} class="bub her">
              <div class="en">{t.en}</div>
              {m.subsPt ? <div class="pt">{t.pt}</div> : null}
              {t.words.length ? (
                <div class="row wrapx mt8" style={{ '--gap': '6px' }}>
                  {t.words.map((w) => (
                    <button
                      type="button"
                      key={w.en}
                      class="pill bl"
                      onClick={activator(undefined, () => void mgWord(i, w.en))}
                    >
                      <Icon name="plus" size={12} />
                      {w.en} · {w.pt}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          );
        return MeTurn(t, i);
      })}
      {m.listening ? (
        <div class="bub me interim">
          <div class="en" id="mg-interim">
            {m.interim || 'Ouvindo…'}
          </div>
        </div>
      ) : null}
      {m.busy ? (
        <div class="thinking">
          <i />
          <i />
          <i />
        </div>
      ) : null}
      {m.ended ? (
        <div class="card paper stack pop" style={{ '--gap': '10px', alignSelf: 'stretch' }}>
          <div class="lbl or">A cena terminou</div>
          <div class="h3">Veja o que foi bem e o que ajustar.</div>
          <Btn label="Ver o relatório" icon="star" cls="block" onClick={() => void mgEnd()} />
        </div>
      ) : null}
    </div>
  );
}

function MeTurn(t: Extract<Turn, { who: 'me' }>, key: number) {
  return (
    <Fragment key={key}>
      <div class="bub me">
        <div class="en">{t.en}</div>
      </div>
      {FbChips(t)}
    </Fragment>
  );
}

function Dock(c: Catalog, m: Session) {
  const hint = m.last?.hint_en;
  const off = m.busy || m.ended;
  return (
    <div class="dock">
      <div class="help">
        {c.mic.help.map((h) => (
          <button type="button" key={h.en} onClick={activator(undefined, () => mgHelp(h.en))}>
            {h.en} <small>{h.pt}</small>
          </button>
        ))}
        <button type="button" onClick={activator(undefined, () => void mgCoach())}>
          <Icon name="book" size={16} /> Me explica em português
        </button>
        {hint ? (
          <button type="button" onClick={activator(undefined, mgHint)}>
            <Icon name="bulb" size={16} /> Dica
          </button>
        ) : null}
        {/* Os dois ajustes da conversa vêm depois de um fio, com o estado à vista (aceso = ligado). O
            nome continua a ação ("Esconder PT", "Mãos livres: não"), como no protótipo. */}
        <i class="mg-sep" aria-hidden="true" />
        <button type="button" class={`mg-tgl${m.subsPt ? ' on' : ''}`} onClick={activator(undefined, mgSubs)}>
          <Icon name="cc" size={16} />
          {m.subsPt ? ' Esconder PT' : ' Mostrar PT'}
        </button>
        {/* Com o agente a conversa já é de mãos livres: o microfone fica aberto. */}
        {m.agent ? null : (
          <button type="button" class={`mg-tgl${m.hands ? ' on' : ''}`} onClick={activator(undefined, mgHands)}>
            <Icon name="ear" size={16} />
            {m.hands ? ' Mãos livres: sim' : ' Mãos livres: não'}
          </button>
        )}
      </div>
      <div class="say">
        {/* O enviar fica dentro do campo (maggie.css): o campo ganha a largura do botão, e a dica "Fale
            no microfone ou digite" cabe inteira num celular estreito. */}
        <div class="mg-field">
          <input
            class="input"
            id="mg-input"
            aria-label="Sua resposta em inglês"
            placeholder={speech.canListen ? 'Fale no microfone ou digite' : 'Digite a sua resposta em inglês'}
            autocomplete="off"
            enterkeyhint="send"
            value={m.typed}
            disabled={off}
            onInput={(e) => {
              m.typed = (e.currentTarget as HTMLInputElement).value;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                mgSend();
              }
            }}
          />
          <button type="button" class="iconbtn mg-send" aria-label="Enviar" onClick={activator(undefined, mgSend)}>
            <Icon name="send" size={20} />
          </button>
        </div>
        {m.agent ? (
          <button
            type="button"
            class={`mic${m.muted ? '' : ' rec'}`}
            aria-label={m.muted ? 'Ligar o microfone' : 'Silenciar o microfone'}
            aria-pressed={!m.muted}
            disabled={off}
            style={off ? { opacity: '.5' } : undefined}
            onClick={activator(undefined, mgMic)}
          >
            <Icon name={m.muted ? 'mic' : 'pause'} size={28} />
          </button>
        ) : (
          <button
            type="button"
            class={`mic${m.listening ? ' rec' : ''}`}
            aria-label={m.listening ? 'Parar' : 'Falar'}
            disabled={off}
            style={off ? { opacity: '.5' } : undefined}
            onClick={activator(undefined, mgMic)}
          >
            <Icon name={m.listening ? 'stop' : 'mic'} size={28} />
          </button>
        )}
      </div>
    </div>
  );
}

function PronPanel(c: Catalog, m: Session) {
  const list = c.mic.pron;
  const it = list[m.pronIdx];
  const r = m.pronRes;
  const p = S().profile;
  const training = p ? defaults(p).training : false;
  const A = assistant(c);
  if (!it) return null;
  const lastOne = m.pronIdx >= list.length - 1;
  const good = !!r && r.score >= 8;
  // Celular: o cartão rola sozinho sob o palco (o avatar nunca sai da tela) e a navegação fica presa
  // embaixo, como a barra da conversa. Desktop: o cartão e a navegação na coluna da direita.
  return (
    <div class="mg-pron">
      <div class="mg-pron-scroll">
        <div class="card paper stack tc mg-pcard">
          <div class="mg-phead">
            <div class="lbl">{`Frase ${m.pronIdx + 1} de ${list.length}`}</div>
            {/* O progresso das frases: as já vistas cheias, a atual comprida. */}
            <div class="mg-dots" aria-hidden="true">
              {list.map((x, i) => (
                <i key={x.en} class={i < m.pronIdx ? 'done' : i === m.pronIdx ? 'cur' : ''} />
              ))}
            </div>
          </div>
          <div class="h1 mg-phrase" lang="en">
            {it.en}
          </div>
          <div class="fb tip mg-ptip">
            <b>Dica {of(A)}:</b> {it.tip}
          </div>
          <div class="row center mg-pctl">
            <Btn label="Ouvir" kind="ghost compact" icon="speaker" onClick={mgPronHear} />
            <button
              type="button"
              class={`mic${m.pronState === 'rec' ? ' rec' : ''}`}
              aria-label="Gravar"
              onClick={activator(undefined, () => void mgPronRec())}
            >
              <Icon name={m.pronState === 'rec' ? 'stop' : 'mic'} size={28} />
            </button>
          </div>
          <div class="sm mg-pstate" aria-live="polite">
            {m.pronState === 'rec'
              ? 'Ouvindo… toque para parar'
              : m.pronState === 'busy'
                ? `${The(A)} está ouvindo…`
                : 'Toque no microfone e diga a frase'}
          </div>
          {r ? (
            // A nota e o retorno num bloco só: a nota à esquerda do elogio, os ajustes embaixo.
            <div class="mg-pres pop" id="mg-pres">
              <div class={`fb ${good ? 'ok' : 'fix'}`}>
                <div class="mg-reshead">
                  {training ? null : (
                    <span class={`row base mg-score ${good ? 'ok' : 'fix'}`}>
                      <span class="num">{r.score}</span>
                      <span class="h3 muted">/10</span>
                    </span>
                  )}
                  <b>{r.praise_pt}</b>
                </div>
                {r.heard ? (
                  <div class="mg-resline">
                    <span class="sm">Entendi: “{r.heard}”</span>
                  </div>
                ) : null}
                {(r.issues || []).map((x) => (
                  <div key={x.word} class="mg-resline">
                    <b>{x.word}:</b> {x.issue_pt ? `${x.issue_pt} ` : ''}
                    {x.tip_pt}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
      <div class="row mg-pnav">
        <Btn label="Anterior" kind="ghost compact" icon="back" cls="grow" onClick={() => mgPronNav(-1)} />
        <Btn
          label={lastOne ? 'Encerrar' : 'Próxima frase'}
          kind="compact"
          iconR={lastOne ? undefined : 'next'}
          cls="grow"
          onClick={() => (lastOne ? void mgEnd() : mgPronNav(1))}
        />
      </div>
    </div>
  );
}

const HOW = (c: Catalog) => {
  const A = assistant(c);
  return [
    `${The(A)} fala em inglês, no seu nível. A legenda em português pode ficar ligada.`,
    'Responda falando no microfone ou digitando.',
    'Cada fala sua recebe retorno: certo, ajuste (em azul) ou mais natural.',
    'No fim, o relatório mostra o que foi bem, o que ajustar e as palavras novas.',
  ];
};

const dayFmt = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' });

const rowBtn = {
  width: '100%',
  textAlign: 'left',
  padding: '12px 14px',
  borderRadius: '12px',
  background: 'var(--navyD)',
  border: '1.5px solid var(--navy3)',
  color: '#fff',
} as const;

/** Uma linha de informação: ícone, valor sobre o rótulo, com o mesmo peso de texto em toda a faixa. */
function InfoRow(icon: string, value: string, label: string) {
  return (
    <div class="row" style={{ '--gap': '10px', minWidth: '0' }}>
      <Icon name={icon} size={18} extra={{ style: { color: '#FFD27A', flex: 'none' } }} />
      <span class="stack" style={{ '--gap': '1px', minWidth: '0' }}>
        <b style={{ color: '#fff', fontSize: '1rem', lineHeight: '1.25', whiteSpace: 'nowrap' }}>{value}</b>
        <span class="xs" style={{ ...READ, lineHeight: '1.3', whiteSpace: 'nowrap' }}>
          {label}
        </span>
      </span>
    </div>
  );
}

/**
 * Faixa sob o botão de começar: os minutos do mês, com uma barra do que ainda resta, e, quando
 * ligado, o modo treino à direita, separado por um fio. Uma faixa só, em vez de dois cartões.
 */
function Allowance(left: number, limit: number, training: boolean) {
  const pct = limit > 0 ? Math.max(0, Math.min(100, (left / limit) * 100)) : 0;
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: training ? 'minmax(0, 1fr) auto' : 'minmax(0, 1fr)',
        alignItems: 'center',
        gap: '14px',
        padding: '12px 14px',
        borderRadius: '14px',
        border: '1.5px solid var(--navy3)',
        background: 'var(--navyD)',
      }}
    >
      <div class="stack" style={{ '--gap': '8px', minWidth: '0' }}>
        {InfoRow('clock', `${left} de ${limit} min`, 'restantes no mês')}
        <div
          aria-hidden="true"
          style={{ height: '6px', borderRadius: '999px', background: 'var(--navy3)', overflow: 'hidden' }}
        >
          <div style={{ width: `${pct}%`, height: '100%', borderRadius: '999px', background: '#FFD27A' }} />
        </div>
      </div>
      {training ? (
        <div
          style={{ paddingLeft: '14px', borderLeft: '1.5px solid var(--navy3)', alignSelf: 'stretch', display: 'flex' }}
        >
          {InfoRow('heart', 'Modo treino', 'sem nota')}
        </div>
      ) : null}
    </div>
  );
}

/**
 * As frases de socorro da conversa (desktop, sob os modos): toque para ouvir. É o último cartão da
 * coluna da esquerda e estica até o fim dela, como o último da direita: as duas terminam juntas.
 */
function HelpCard(c: Catalog) {
  return (
    <div class="card stack" style={{ '--gap': '12px', flex: '1 0 auto' }}>
      {/* Título e, logo abaixo, a instrução: como os outros cartões da tela. */}
      <div class="stack" style={{ '--gap': '4px' }}>
        <div class="h3" style={{ color: '#fff' }}>
          Se travar, é só pedir
        </div>
        <span class="xs" style={READ}>
          Toque para ouvir. Na conversa, ficam sob a resposta.
        </span>
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${Math.min(3, c.mic.help.length)}, minmax(0, 1fr))`,
          gap: '8px',
        }}
      >
        {c.mic.help.map((h) => (
          <button
            type="button"
            key={h.en}
            class="row top"
            style={{ ...rowBtn, '--gap': '10px' }}
            onClick={activator(undefined, () => void maggieSays(h.en, { rate: 0.85 }))}
          >
            <Icon name="speaker" size={18} extra={{ style: { color: '#FFD27A', flex: 'none', marginTop: '2px' } }} />
            <span class="stack" style={{ '--gap': '2px', minWidth: '0' }}>
              <b style={{ fontSize: '.95rem' }}>{h.en}</b>
              <span class="xs" style={{ ...READ, color: '#EEF2F9', fontWeight: '600' }}>
                {h.pt}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Coluna da direita no lobby (desktop): a cena e o botão de começar, como funciona e as últimas conversas. */
function LobbyAside(c: Catalog, start: ComponentChildren) {
  const A = assistant(c);
  // Uma conversa que o servidor fechou sozinho, sem nenhuma fala sua e sem relatório, não é histórico.
  const kept = S().maggie.sessions.filter((x) => !!x.report || x.turns.some((t) => t.who === 'me'));
  const sessions = kept.slice(0, 4);
  const totalMin = Math.round(kept.reduce((n, x) => n + x.secs, 0) / 60);
  const totalMine = kept.reduce((n, x) => n + x.turns.filter((t) => t.who === 'me').length, 0);
  // O total do que ficou guardado, numa linha sob o título do cartão.
  const totals = `${kept.length} ${kept.length === 1 ? 'conversa' : 'conversas'} · ${totalMin} min no total · ${totalMine} ${totalMine === 1 ? 'fala sua' : 'falas suas'}`;
  return (
    <div style={{ flex: '1', minHeight: '0', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
      {start}
      {/* Os passos em ritmo fixo, cada um com o número num círculo, sem esticar o cartão. */}
      <div class="transcript" style={{ flex: 'none', overflow: 'visible', paddingBottom: '0' }}>
        <div class="card stack" style={{ '--gap': '14px' }}>
          <div class="h3" style={{ color: '#fff' }}>
            Como funciona
          </div>
          <ol class="stack" style={{ '--gap': '16px', margin: '0', padding: '0', listStyle: 'none' }}>
            {HOW(c).map((t, i) => (
              <li key={t} class="row top" style={{ '--gap': '12px' }}>
                <span
                  class="num"
                  aria-hidden="true"
                  style={{
                    width: '26px',
                    height: '26px',
                    flex: 'none',
                    borderRadius: '50%',
                    background: 'var(--orange)',
                    color: '#fff',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: '800',
                    fontSize: '.85rem',
                  }}
                >
                  {i + 1}
                </span>
                <span class="sm" style={{ color: '#fff', paddingTop: '3px' }}>
                  {t}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div class="stack" style={{ '--gap': '12px', padding: '12px 16px 18px', flex: '1 0 auto' }}>
        {/* Último cartão da coluna: termina junto com a coluna da esquerda. */}
        <div class="card stack" style={{ '--gap': '14px', flex: '1 0 auto' }}>
          <div class="stack" style={{ '--gap': '6px' }}>
            <div class="h3" style={{ color: '#fff' }}>
              Suas últimas conversas
            </div>
            {sessions.length ? (
              <span class="xs" style={READ}>
                {totals}
              </span>
            ) : null}
          </div>
          {sessions.length ? (
            sessions.map((x) => {
              const mineN = x.turns.filter((t) => t.who === 'me').length;
              return (
                <button
                  type="button"
                  key={x.id}
                  class="row"
                  style={{ ...rowBtn, '--gap': '12px' }}
                  onClick={activator(undefined, () => go(`maggie/relatorio/${x.id}`))}
                >
                  <Icon name="chat" size={20} extra={{ style: { color: '#FFD27A', flex: 'none' } }} />
                  <span class="stack grow" style={{ '--gap': '2px', minWidth: '0', flex: '1' }}>
                    <b style={{ fontSize: '.95rem' }}>{sessionTitle(c, x.mode, x.mission)}</b>
                    <span class="xs" style={READ}>
                      {`${dayFmt.format(x.at).replace('.', '')} · ${assistant(c, x.assistant).name} · ${fmt(x.secs)} · ${mineN} ${mineN === 1 ? 'fala sua' : 'falas suas'}`}
                    </span>
                  </span>
                  {/* Um selo branco contornado, sem disputar cor com o botão laranja de começar. */}
                  <span
                    class="xs"
                    style={{
                      ...READ,
                      color: '#fff',
                      fontWeight: '800',
                      flex: 'none',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '4px 8px 4px 12px',
                      borderRadius: '999px',
                      border: '1.5px solid rgba(255, 255, 255, .4)',
                    }}
                  >
                    Relatório
                    <Icon name="next" size={14} />
                  </span>
                </button>
              );
            })
          ) : (
            <div class="xs" style={READ}>
              {`Quando você terminar a primeira conversa com ${the(A)}, o relatório fica guardado aqui.`}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Maggie({ q }: ScreenProps) {
  const [, setTick] = useState(0);
  const c = catalog.value;
  const s = state.value;
  rerender = () => setTick((n) => n + 1);

  // A sessão nasce do link (#/maggie?modo=livre) e é refeita quando ele muda no lobby.
  if (c && (!M || (M.stage === 'lobby' && (q.modo || q.m || q.x) && M.q !== JSON.stringify(q)))) {
    hangup();
    M = newSession(c, q);
  }
  const m = M;
  const inCall = m?.stage === 'call';
  useChrome({ theme: 'navy', tabs: !inCall, nav: 'maggie', title: 'Mic' });

  useEffect(() => {
    if (!catalog.value) void loadCatalog().catch(() => {});
    return () => {
      leave();
      rerender = () => {};
    };
  }, []);

  // O relógio do topo (minutos restantes) anda a cada 15 s durante a conversa.
  useEffect(() => {
    if (!inCall) return;
    const t = setInterval(() => setTick((n) => n + 1), 15000);
    return () => clearInterval(t);
  }, [inCall]);

  // Na conversa, a última fala fica à vista.
  // Na pronúncia, uma nota nova aparece inteira (o cartão rola só até ela, uma vez por nota).
  useLayoutEffect(() => {
    if (M?.stage !== 'call') return;
    if (M.mode === 'pronuncia') {
      if (M.pronRes && M.pronRes !== shownRes) {
        shownRes = M.pronRes;
        // Depois que o palco encolhe (a transição do maggie.css), só o cartão rola até a nota, se ela
        // ainda não couber (scrollIntoView também mexeria nos contêineres de overflow:hidden acima).
        setTimeout(() => {
          const el = document.getElementById('mg-pres');
          const sc = el?.closest('.mg-pron-scroll');
          if (!el || !sc) return;
          const below = el.getBoundingClientRect().bottom - sc.getBoundingClientRect().bottom;
          const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (below > 0) sc.scrollTo({ top: sc.scrollTop + below + 12, behavior: calm ? 'auto' : 'smooth' });
        }, 400);
      }
      return;
    }
    const sc = document.getElementById('mg-tr');
    if (sc) sc.scrollTop = sc.scrollHeight;
  });

  if (!c || !m)
    return <div class="live on-navy" style={{ flex: '1', minHeight: '0', display: 'flex', flexDirection: 'column' }} />;

  const A = assistant(c);
  const desk = layoutOf(s) === 'desktop';
  const callLabel = m.mode === 'missao' ? `Missão · ${mission(c, m.mission)?.t ?? ''}` : (modeCard(c, m.mode)?.t ?? '');
  const top = (
    <header class="topbar">
      <button
        type="button"
        class="iconbtn"
        aria-label={inCall ? 'Encerrar' : 'Voltar'}
        onClick={activator(undefined, inCall ? () => void mgEnd() : mgBack)}
      >
        <Icon name={inCall ? 'close' : 'back'} size={20} />
      </button>
      <div class="ttl">
        <div class="lbl" title={inCall ? callLabel : undefined}>
          {inCall ? callLabel : 'Conversa em tempo real'}
        </div>
        {inCall ? (
          // Na conversa os minutos vão na linha do nome: o rótulo do modo fica com a largura toda.
          <div class="row mg-who">
            <div class="h2">{A.name}</div>
            <span class="pill mg-min" title="Minutos restantes no mês">
              <Icon name="clock" size={13} />
              {`${minutesLeft(m)} min`}
            </span>
          </div>
        ) : desk ? (
          <div class="h2" style={{ color: '#fff', marginTop: '2px' }}>
            {A.name}
          </div>
        ) : (
          // No celular o selo vai para a direita, na linha do nome: o rótulo de cima fica numa linha só.
          <div class="row" style={{ '--gap': '10px', marginTop: '2px', justifyContent: 'space-between' }}>
            <div class="h2" style={{ color: '#fff' }}>
              {A.name}
            </div>
            <AiBadge />
          </div>
        )}
      </div>
      {inCall ? <Btn label="Encerrar" kind="compact" onClick={() => void mgEnd()} /> : desk ? <AiBadge /> : null}
    </header>
  );
  const talk =
    m.mode === 'pronuncia' ? (
      PronPanel(c, m)
    ) : (
      <>
        {Transcript(c, m)}
        {Dock(c, m)}
      </>
    );
  const lobby = inCall ? null : Lobby(c, m, desk);
  // Na conversa a tela não rola: o palco (o avatar) fica sempre inteiro à vista e só a conversa (ou o
  // cartão da frase) rola sob ele, com a barra do microfone presa embaixo. Celular em pé: palco em
  // cima, conversa embaixo; deitado e desktop: palco à esquerda, conversa à direita (maggie.css).
  const body = inCall ? (
    <div class="live-grid mg-grid">
      <div class="left mg-stagecol">
        {MicStage(c, m)}
        {desk ? (
          <div class="xs mg-note">
            A legenda mostra a última fala {of(A)}. Toque nas palavras azuis para levar para os Cards.
          </div>
        ) : null}
      </div>
      <div class="right mg-talkcol">{talk}</div>
    </div>
  ) : desk ? (
    <div class="live-grid">
      <div class="left stack" style={{ '--gap': '16px' }}>
        {MicStage(c, m)}
        {lobby?.setup}
      </div>
      <div class="right">{LobbyAside(c, lobby?.start)}</div>
    </div>
  ) : (
    <div class="scroll" id="mg-scroll">
      {/* No lobby a foto ganha um respiro sob o topo (o selo "Modo demo" não encosta nela). */}
      <div class="mg-hero">{MicStage(c, m)}</div>
      <div class="wrap mg-setup">{lobby?.setup}</div>
    </div>
  );
  return (
    <div
      class={`live on-navy mg ${inCall ? 'mg-call' : 'mg-lobby'}`}
      data-mode={m.mode}
      data-res={inCall && m.mode === 'pronuncia' && m.pronRes ? '' : undefined}
      style={{ flex: '1', minHeight: '0', display: 'flex', flexDirection: 'column' }}
    >
      {top}
      {body}
    </div>
  );
}
