import { z } from 'zod';
import { ELEVEN_VOICE_ID_RE, EPISODE_EXTRAS, STEP_COUNT } from '../constants';
import { captionFonts } from '../domain/captions';
import { YOUTUBE_ID_RE } from '../domain/youtube';

// Published content snapshots (R2 content/{ver}/*). Field names follow the prototype's js/data/* so the
// screen port stays mechanical; tuples ([en, pt], [name, ini, color]) became objects.
// Every array item that user state or an award key points at carries a stable `id`.
// Media fields hold app URLs (/m/...) resolved by compile; null means "none".

export const MediaUrl = z.string().min(1);
export const OptMedia = MediaUrl.nullable();
export const HexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

export const Bilingual = z.object({ en: z.string(), pt: z.string() });
export type Bilingual = z.infer<typeof Bilingual>;

// ---------- Course structure ----------

export const Step = z.object({
  n: z.int().min(1).max(10),
  name: z.string(),
  pt: z.string(),
  group: z.string().optional(),
});
export type Step = z.infer<typeof Step>;

export const Season = z.object({ n: z.int().positive(), title: z.string(), synopsis: z.string().nullable() });
export type Season = z.infer<typeof Season>;

export const CastMember = z.object({ initials: z.string(), color: HexColor });
export type CastMember = z.infer<typeof CastMember>;

export const EpisodeStatus = z.enum(['title_only', 'draft', 'published']);
export type EpisodeStatus = z.infer<typeof EpisodeStatus>;

export const EpisodeIndexEntry = z.object({
  num: z.int().positive(),
  title: z.string(),
  status: EpisodeStatus,
  season: z.int().positive().nullable(),
  materials: z.int().positive().nullable(),
  extra: z.string().nullable().default(null),
  extras: z.array(z.enum(EPISODE_EXTRAS)).default([]),
});
export type EpisodeIndexEntry = z.infer<typeof EpisodeIndexEntry>;

// ---------- Onboarding option lists (option_lists table) ----------

export const OptionItem = z.object({
  k: z.string(),
  t: z.string(),
  s: z.string().optional(),
  icon: z.string().optional(),
  img: MediaUrl.optional(),
});
export type OptionItem = z.infer<typeof OptionItem>;

export const LevelOption = OptionItem.extend({ season: z.int().positive(), cefr: z.string() });
export type LevelOption = z.infer<typeof LevelOption>;

export const OnbStep = z.object({
  k: z.string(),
  t: z.string(),
  h: z.string(),
  s: z.string(),
  skip: z.boolean().optional(),
});
export type OnbStep = z.infer<typeof OnbStep>;

export const MinutesOption = z.object({ k: z.int().positive(), t: z.string() });

export const OnboardingLists = z.object({
  steps: z.array(OnbStep),
  ages: z.array(OptionItem),
  occup: z.array(OptionItem),
  areas: z.array(OptionItem),
  levels: z.array(LevelOption),
  goals: z.array(OptionItem),
  deadlines: z.array(OptionItem),
  history: z.array(OptionItem),
  fails: z.array(OptionItem),
  formats: z.array(OptionItem),
  /** Keyed by format. Genre keys repeat across formats (option_lists.scope = format). */
  genres: z.record(z.string(), z.array(OptionItem)),
  themes: z.array(OptionItem),
  diffs: z.array(OptionItem),
  styles: z.array(OptionItem),
  company: z.array(OptionItem),
  feedback: z.array(OptionItem),
  days: z.array(z.string()).length(7),
  minutes: z.array(MinutesOption),
  remindMax: z.int().positive(),
  motives: z.array(OptionItem),
});
export type OnboardingLists = z.infer<typeof OnboardingLists>;

/** Foco da semana per difficulty key; {oA} is replaced with "a Maggie" / "o Robert". */
export const FocusCard = z.object({ t: z.string(), b: z.string(), cta: z.string(), go: z.string() });
export type FocusCard = z.infer<typeof FocusCard>;

export const PersonalizeMaps = z.object({
  formatWord: z.record(z.string(), z.string()),
  /** Formats that are not screen formats map to an Extras theme (viagens→viagem, business→negocios). */
  formatTheme: z.record(z.string(), z.string()),
});
export type PersonalizeMaps = z.infer<typeof PersonalizeMaps>;

export const Shelf = z.object({ k: z.string(), t: z.string() });
export type Shelf = z.infer<typeof Shelf>;

// ---------- Assistants (public fields only; persona never leaves the server) ----------

export const ClipState = z.enum(['idle', 'talk', 'talk-happy', 'talk-soft']);
export type ClipState = z.infer<typeof ClipState>;

export const AssistantVoice = z.object({
  gender: z.enum(['female', 'male']),
  pitch: z.number(),
  rate: z.number(),
  /** Server TTS speaker (allowlisted). */
  tts: z.string(),
  /** Preferred browser voice name, e.g. "Ana" for Zach. */
  prefer: z.string().optional(),
  preferPitch: z.number().optional(),
  preferRate: z.number().optional(),
});
export type AssistantVoice = z.infer<typeof AssistantVoice>;

/** Mic modes an ElevenLabs agent can hold (pronúncia scores single sentences, so it stays ours). */
export const AGENT_MODES = ['livre', 'missao', 'extra'] as const;
export const AgentMode = z.enum(AGENT_MODES);
export type AgentMode = z.infer<typeof AgentMode>;

/** Assistia avatar slug: the path segment of https://assistia-backend…/embed/<slug>. */
export const ASSISTIA_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,59}$/i;
/** ElevenLabs Agents Platform id ("agent_…"). */
export const ELEVEN_AGENT_ID_RE = /^agent_[a-z0-9]{8,60}$/i;

/**
 * PROD (spec 05 "Mic avatar per assistant"): what the Mic stage shows for an assistant. null = its own
 * 3D model or video clips. `assistia`: the Assistia embed gives the face and voice, our tutor writes
 * every line. `elevenlabs`: in `modes`, the conversation itself runs on an ElevenLabs agent (its own
 * voice, ears and brain); the agent id stays on the server, which hands out signed URLs.
 */
export const MicAvatar = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('assistia'),
    slug: z.string().regex(ASSISTIA_SLUG_RE, 'Identificador do avatar inválido.'),
  }),
  z.object({
    kind: z.literal('elevenlabs'),
    agentId: z.string().regex(ELEVEN_AGENT_ID_RE, 'ID de agente inválido (começa com "agent_").'),
    modes: z.array(AgentMode).min(1, 'Escolha pelo menos um modo.').max(AGENT_MODES.length),
  }),
]);
export type MicAvatar = z.infer<typeof MicAvatar>;

/** The catalog's copy: the agent id never reaches the client. */
export const MicAvatarPublic = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('assistia'), slug: z.string() }),
  z.object({ kind: z.literal('elevenlabs'), modes: z.array(AgentMode) }),
]);
export type MicAvatarPublic = z.infer<typeof MicAvatarPublic>;

export const AssistantPublic = z.object({
  k: z.string(),
  name: z.string(),
  full: z.string(),
  art: z.enum(['a', 'o']),
  age: z.int().nullable(),
  aka: z.array(z.string()),
  role: z.string(),
  tag: z.string(),
  style: z.string(),
  hello: Bilingual,
  voice: AssistantVoice,
  poster: OptMedia,
  thumb: OptMedia,
  clips: z.partialRecord(ClipState, MediaUrl),
  /** Absent in catalogs published before migration 0019 (the client then keeps its old defaults). */
  avatar: MicAvatarPublic.nullable().optional(),
});
export type AssistantPublic = z.infer<typeof AssistantPublic>;

// ---------- Extras and albums ----------

export const ExtraCast = z.object({ name: z.string(), initials: z.string(), color: HexColor });
export type ExtraCast = z.infer<typeof ExtraCast>;

export const ExtraMeta = z.object({
  id: z.string(),
  title: z.string(),
  kind: z.string(),
  format: z.string(),
  genres: z.array(z.string()),
  themes: z.array(z.string()),
  level: z.string(),
  cefr: z.int().min(1).max(3),
  ep: z.string(),
  dur: z.string(),
  cover: OptMedia,
  scene: OptMedia,
  synopsis: z.string(),
  cast: z.array(ExtraCast),
  dub: z.string(),
  premiere: z.boolean(),
  locked: z.boolean(),
  premium: z.boolean(),
  /**
   * PROD (0028): the scene as a YouTube video id (youtube-nocookie iframe). The script follows the video
   * by the lines' times; `scene` stays as the still picture. Absent = the prototype's still scene.
   */
  sceneYoutube: z.string().regex(YOUTUBE_ID_RE).optional(),
});
export type ExtraMeta = z.infer<typeof ExtraMeta>;

export const ExtraLine = z.object({
  who: z.string(),
  en: z.string(),
  pt: z.string(),
  /** PROD (0028): when the line is heard in the Extra's YouTube video, seconds. Shipped only with that video. */
  t: z.number().min(0).max(36_000).optional(),
  end: z.number().min(0).max(36_000).optional(),
});
export type ExtraLine = z.infer<typeof ExtraLine>;

/** PROD (0027): the look of the captions over a YouTube video (episodes; Extras since 0029). */
const captionColor = z.string().regex(/^#[0-9a-f]{6}$/i);
const captionText = z
  .object({
    font: z.enum(captionFonts),
    size: z.number().int().min(70).max(150),
    weight: z.union([z.literal(400), z.literal(600), z.literal(700), z.literal(800)]),
    color: captionColor,
    shadow: captionColor,
    strength: z.number().int().min(0).max(3),
  })
  .strict();
export const CaptionStyle = z
  .object({
    en: captionText,
    pt: captionText,
    bottom: z.number().int().min(3).max(40),
  })
  .strict();
export type CaptionStyle = z.infer<typeof CaptionStyle>;

/** extra/{id}.json */
export const Extra = ExtraMeta.extend({
  lines: z.array(ExtraLine),
  vocab: z.array(Bilingual),
  /** PROD (0029): the look of the lines over the YouTube video. Absent = the default. */
  captionStyle: CaptionStyle.optional(),
});
export type Extra = z.infer<typeof Extra>;

export const KaraokeLine = z.object({ en: z.string(), pt: z.string(), gap: z.string() });
export type KaraokeLine = z.infer<typeof KaraokeLine>;

export const Track = z.object({
  id: z.string(),
  title: z.string(),
  from: z.string(),
  audio: OptMedia,
  ep: z.int().positive().optional(),
  bpm: z.int().positive().optional(),
  /** Synth key, 0..11 semitones. */
  key: z.int().min(0).max(11).optional(),
  /** Compile inlines the episode lyrics (with their gaps) for tracks that point at an episode. */
  lines: z.array(KaraokeLine),
});
export type Track = z.infer<typeof Track>;

/**
 * PROD: id of the album track compile adds for a published episode no album lists (`e3-song`). The
 * worker's karaoke and song routes read it as "the episode's song".
 */
export const autoTrackId = (ep: number): string => `e${ep}-song`;
/** Episode number of an autoTrackId, or null. */
export function autoTrackEp(id: string): number | null {
  const m = /^e([1-9]\d{0,3})-song$/.exec(id);
  return m ? Number(m[1]) : null;
}

export const Album = z.object({
  id: z.string(),
  title: z.string(),
  sub: z.string(),
  level: z.string(),
  img: OptMedia,
  genres: z.array(z.string()),
  tracks: z.array(Track),
});
export type Album = z.infer<typeof Album>;

// ---------- Mic (maggie.js) ----------

export const MicMode = z.enum(['livre', 'missao', 'pronuncia', 'extra']);
export type MicMode = z.infer<typeof MicMode>;

export const MicModeCard = z.object({ k: MicMode, t: z.string(), s: z.string(), icon: z.string() });
export type MicModeCard = z.infer<typeof MicModeCard>;

/** {N} = student name, {A} = assistant name, {oA} = "a Maggie" / "o Robert". */
export const ScriptLine = Bilingual.extend({ end: z.boolean().optional() });
export type ScriptLine = z.infer<typeof ScriptLine>;

export const MissionTurn = ScriptLine.extend({ words: z.array(Bilingual) });
export type MissionTurn = z.infer<typeof MissionTurn>;

export const Mission = z.object({
  k: z.string(),
  t: z.string(),
  role: z.string(),
  goal: z.string(),
  turns: z.array(MissionTurn).min(1),
});
export type Mission = z.infer<typeof Mission>;

export const PronPhrase = z.object({ id: z.string(), en: z.string(), target: z.string(), tip: z.string() });
export type PronPhrase = z.infer<typeof PronPhrase>;

export const MicCatalog = z.object({
  modes: z.array(MicModeCard),
  /** Keyed by format, plus "_" as the fallback opener. */
  openers: z.record(z.string(), Bilingual),
  follow: z.array(ScriptLine),
  missions: z.array(Mission),
  pron: z.array(PronPhrase),
  help: z.array(Bilingual),
});
export type MicCatalog = z.infer<typeof MicCatalog>;

// ---------- Gamification and SRS ----------

export const POINT_KINDS = [
  'step',
  'episode',
  'ex_right',
  'mic_try',
  'mic_good',
  'song',
  'maggie_turn',
  'maggie_session',
  'extra',
  'dub',
  'card',
  'quiz_hit',
  'test_pass',
  'mission',
  'word',
  // PROD (spec 07): passing a season test, award key season_pass:{n}.
  'season_pass',
] as const;
export const PointKind = z.enum(POINT_KINDS);
export type PointKind = z.infer<typeof PointKind>;

export const LevelDef = z.object({ n: z.int().positive(), min: z.int().min(0), name: z.string() });
export type LevelDef = z.infer<typeof LevelDef>;

export const BadgeDef = z.object({ id: z.string(), t: z.string(), s: z.string(), icon: z.string() });
export type BadgeDef = z.infer<typeof BadgeDef>;

export const GameCatalog = z.object({
  points: z.record(PointKind, z.int().min(0)),
  levels: z.array(LevelDef).min(1),
  badges: z.array(BadgeDef),
});
export type GameCatalog = z.infer<typeof GameCatalog>;

export const SrsGrade = z.object({ label: z.string(), hint: z.string(), ms: z.int().min(0) });
export type SrsGrade = z.infer<typeof SrsGrade>;

// ---------- catalog.json ----------

export const Catalog = z.object({
  version: z.string(),
  steps: z.array(Step).length(STEP_COUNT),
  seasons: z.array(Season),
  /** Episode titles by position (index = num - 1), as TIE.data.TITLES. */
  titles: z.array(z.string()),
  episodes: z.array(EpisodeIndexEntry),
  cast: z.record(z.string(), CastMember),
  onboarding: OnboardingLists,
  focus: z.record(z.string(), FocusCard),
  personalize: PersonalizeMaps,
  assistants: z.array(AssistantPublic).min(1),
  extras: z.array(ExtraMeta),
  extrasShelves: z.array(Shelf),
  albums: z.array(Album),
  mic: MicCatalog,
  game: GameCatalog,
  srs: z.object({ grades: z.array(SrsGrade).length(4) }),
  /**
   * Images the prototype screens hardcode (content_blobs.ui_images), keyed by their path under
   * assets/img/gen/ without extension: 'bg/home', 'bg/maggie-set', 'avatar/user-1', ... (login's
   * background ships as the static /img/login.webp, since it shows before the media cookie exists).
   */
  images: z.record(z.string(), MediaUrl).optional(),
});
export type Catalog = z.infer<typeof Catalog>;

// ---------- ep/{n}.json ----------

export const BlockRow = z.object({
  en: z.string(),
  pt: z.string().optional(),
  q: z.string().optional(),
  bad: z.string().optional(),
  note: z.string().optional(),
});
export type BlockRow = z.infer<typeof BlockRow>;

/** Lesson / Take Five block, rendered by TIE.blocks. */
export const Block = z.object({
  k: z.string(),
  title: z.string().optional(),
  body: z.string().optional(),
  body2: z.string().optional(),
  rows: z.array(BlockRow).optional(),
  bullets: z.array(z.string()).optional(),
  callout: z.string().optional(),
  badLabel: z.string().optional(),
});
export type Block = z.infer<typeof Block>;

export const LyricLine = z.object({
  /** Stable id (`e1-ly0`); compile fills it positionally when a row lacks it. */
  id: z.string().optional(),
  en: z.string(),
  pt: z.string(),
  gap: z.string().optional(),
  /**
   * PROD: start of the line in the episode recording, in seconds. The player follows these times when
   * set (domain/songSync.ts) and the prototype's proportional highlight when no line has one.
   */
  t: z.number().min(0).max(3600).optional(),
});
export type LyricLine = z.infer<typeof LyricLine>;

/** PROD (0026): one bilingual caption of the YouTube scene; times in seconds. */
export const CaptionLine = z
  .object({
    t: z.number().min(0).max(36_000),
    end: z.number().min(0).max(36_000),
    en: z.string().trim().min(1).max(300),
    pt: z.string().max(300),
  })
  .refine((l) => l.end > l.t, { path: ['end'], message: 'O fim precisa vir depois do início.' });
export type CaptionLine = z.infer<typeof CaptionLine>;

/** Take a Look word with its stable id (`e1-vi0`). */
export const VisualWord = Bilingual.extend({ id: z.string().optional() });
export type VisualWord = z.infer<typeof VisualWord>;

export const DialogLine = z.object({
  /** Stable id (`e1-dl0`); compile fills it positionally when a row lacks it. */
  id: z.string().optional(),
  /** '' for stage directions, 'All' for everyone. */
  who: z.string(),
  en: z.string(),
  pt: z.string(),
  stage: z.boolean().optional(),
  err: z.string().optional(),
  hook: z.string().optional(),
});
export type DialogLine = z.infer<typeof DialogLine>;

export const MicPhrase = z.object({
  id: z.string(),
  en: z.string(),
  tip: z.string(),
  /** Scripted demo score used when no microphone is available. */
  result: z.int().min(0).max(10),
  blue: z.boolean().optional(),
  fb: z.string(),
  /** PROD (0017): the character who says it (its voice reads it); absent = the narration. */
  who: z.string().optional(),
});
export type MicPhrase = z.infer<typeof MicPhrase>;

export const PronNote = z.object({
  k: z.string(),
  parts: z.array(z.object({ b: z.string(), t: z.string() })),
  pairs: z.array(z.object({ a: z.string(), b: z.string(), c: z.string() })),
  words: z.array(z.string()),
});
export type PronNote = z.infer<typeof PronNote>;

export const AwayExp = z.object({ en: z.string(), pt: z.string(), note: z.string().optional() });
export type AwayExp = z.infer<typeof AwayExp>;

// Answers ship to the client for instant feedback (as in the prototype); the server re-grades from D1
// before recording answers or awarding points.
export const ExerciseItem = z.object({
  id: z.string(),
  q: z.string(),
  opts: z.array(z.string()).min(2).max(4),
  a: z.int().min(0).max(3),
  fix: z.string().optional(),
  say: z.string().optional(),
});
export type ExerciseItem = z.infer<typeof ExerciseItem>;

export const Exercise = z.object({
  id: z.string(),
  /** 'escrito' | 'com áudio' | 'música' */
  kind: z.string(),
  title: z.string(),
  intro: z.string().optional(),
  audio: z.enum(['tts', 'song']).optional(),
  audioLabel: z.string().optional(),
  items: z.array(ExerciseItem).min(1),
});
export type Exercise = z.infer<typeof Exercise>;

export const EpisodeDone = z.object({
  title: z.string(),
  /** {N} = student name. */
  line: z.string(),
  nextNum: z.string(),
  nextTitle: z.string(),
  nextSub: z.string(),
  nextNote: z.string(),
  cta: z.string(),
  /** Hash route without "#/" (the seed maps the prototype's shortcuts: 'ep2', 'home'). */
  go: z.string(),
});
export type EpisodeDone = z.infer<typeof EpisodeDone>;

/**
 * PROD (spec 05 "Lesson voices", 0016): the ElevenLabs voices of one lesson. `narrator` reads what no
 * character says (vocabulary, Mic phrases, Take Away, exercises); `cast` maps a character name (as in
 * the dialogue) to its voice. Anything not set uses the course voice (Configurações → Vozes).
 */
export const EpisodeVoices = z.object({
  narrator: z.string().regex(ELEVEN_VOICE_ID_RE).nullable().optional(),
  /** PROD: one step's own narration (step number → voice id), over `narrator` for that step. */
  steps: z.record(z.string().regex(/^[0-9]{1,2}$/), z.string().regex(ELEVEN_VOICE_ID_RE)).optional(),
  cast: z.record(z.string().min(1).max(40), z.string().regex(ELEVEN_VOICE_ID_RE)).optional(),
  /**
   * PROD (spec 05 "Extras voices"): this episode's Take Some Extras. `narrator` = the extras' own voice
   * (anyone speaking there without a voice of their own); `cast` = a character's voice in the extras
   * (e.g. Margaret in Take the Lead). Unset = the course's extras voice (Configurações → Vozes).
   */
  extras: z
    .object({
      narrator: z.string().regex(ELEVEN_VOICE_ID_RE).nullable().optional(),
      cast: z.record(z.string().min(1).max(40), z.string().regex(ELEVEN_VOICE_ID_RE)).optional(),
    })
    .optional(),
});
export type EpisodeVoices = z.infer<typeof EpisodeVoices>;

export const Episode = z.object({
  num: z.int().positive(),
  title: z.string(),
  status: EpisodeStatus,
  season: z.int().positive().nullable(),
  materials: z.int().positive(),
  synopsis: z.string(),
  introAudio: OptMedia,
  songAudio: OptMedia,
  songTitle: z.string(),
  sceneVideo: OptMedia,
  /**
   * PROD (0020): the scene video as a YouTube video id (played in a youtube-nocookie iframe) instead of
   * an uploaded file; when set, sceneVideo is null.
   */
  sceneYoutube: z.string().regex(YOUTUBE_ID_RE).nullable().optional(),
  /** PROD (0026): captions of the YouTube scene, shown over the picture. Absent = none. */
  sceneCaptions: z.array(CaptionLine).optional(),
  sceneCaptionStyle: CaptionStyle.optional(),
  /** PROD (0014): Take a Look's context audio, "1º Ouça o contexto e prepare a mente". */
  lookAudio: OptMedia.optional(),
  /** PROD (0014): questions of the episode test (Take the Test, the last step); 0 = no test. */
  testCount: z.int().min(0).optional(),
  /** Still shown in Take a Look when there is no video. */
  sceneImage: OptMedia,
  sceneNote: z.string(),
  lyrics: z.array(LyricLine),
  cast: z.array(z.string()),
  visual: z.array(VisualWord),
  dialogTitle: z.string(),
  dialogSub: z.string(),
  dialog: z.array(DialogLine),
  mic: z.array(MicPhrase),
  lesson: z.array(Block),
  pron: PronNote.nullable(),
  awayExp: z.array(AwayExp),
  awayWords: z.array(z.string()),
  ex: z.array(Exercise),
  done: EpisodeDone,
  /** PROD (0016): the lesson's voices; absent or empty = the course voices. */
  voices: EpisodeVoices.optional(),
});
export type Episode = z.infer<typeof Episode>;

// ---------- materials/{n}.json: an episode's Take the Test and Take Some Extras ----------

/** {N} = student name. A wrong option carries `fix`. */
export const LeadOption = Bilingual.extend({ fix: z.string().optional() });
export const LeadTurn = z.object({ m: Bilingual, opts: z.array(LeadOption).min(1) });
export type LeadTurn = z.infer<typeof LeadTurn>;

export const ChatTurn = z.object({ her: Bilingual, sug: z.array(LeadOption) });
export type ChatTurn = z.infer<typeof ChatTurn>;

export const EpisodeExtraCard = z.object({
  name: z.string(),
  pt: z.string(),
  desc: z.string(),
  meta: z.string(),
  /** Hash route; '' = "Em produção". */
  go: z.string(),
});
export type EpisodeExtraCard = z.infer<typeof EpisodeExtraCard>;

export const TestQuestion = z
  .object({
    id: z.string(),
    n: z.int().positive(),
    q: z.string(),
    rev: z.string(),
    ep: z.int().positive(),
    step: z.int().min(1).max(10),
    opts: z.array(z.string()).min(2).optional(),
    a: z.int().min(0).optional(),
    /** Accepted typed answers, already normalized with norm(). */
    acc: z.array(z.string()).min(1).optional(),
    show: z.string().optional(),
    /** Text spoken by the audio button. */
    audio: z.string().optional(),
  })
  .refine((q) => (q.opts !== undefined && q.a !== undefined) || q.acc !== undefined, {
    message: 'question needs opts+a or acc',
  });
export type TestQuestion = z.infer<typeof TestQuestion>;

export const TestPart = z.object({ title: z.string(), qs: z.array(TestQuestion).min(1) });
export type TestPart = z.infer<typeof TestPart>;

export const Materials = z.object({
  num: z.int().positive(),
  episodes: z.array(z.int().positive()),
  five: z.array(Block),
  lead: z.array(LeadTurn),
  chat: z.array(ChatTurn),
  extrasCards: z.array(EpisodeExtraCard),
  /**
   * PROD (0018, spec 05 "Take Some Extras at the end of every episode"): the extras the episode's
   * Concluído screen offers, in this order. Absent = all of them.
   */
  extrasOn: z.array(z.enum(EPISODE_EXTRAS)).optional(),
  passScore: z.int().min(0),
  testEnabled: z.boolean().default(true),
  testRequiredEpisodes: z.array(z.int().positive()).default([]),
  testMinCompleted: z.int().positive().nullable().default(null),
  test: z.array(TestPart),
});
export type Materials = z.infer<typeof Materials>;

// ---------- Manifest ----------

export const ContentManifest = z.object({
  version: z.string(),
  publishedAt: z.int(),
  files: z.object({
    catalog: z.literal('catalog.json'),
    episodes: z.array(z.int().positive()),
    materials: z.array(z.int().positive()),
    extras: z.array(z.string()),
  }),
});
export type ContentManifest = z.infer<typeof ContentManifest>;

/** File names inside content/{ver}/, also the :file part of /api/content/v/:ver/:file. */
export const CONTENT_FILES = {
  catalog: 'catalog.json',
  episode: (num: number) => `ep/${num}.json`,
  materials: (num: number) => `materials/${num}.json`,
  extra: (id: string) => `extra/${id}.json`,
} as const;
