// Limits and fixed names shared by client and Workers. Anything an admin can tune lives in D1 instead.

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const LIMITS = {
  // Spec 01 and the prototype copy ("Mínimo de 6 caracteres"): signup, reset, password change.
  passwordMin: 6,
  passwordMax: 128,
  emailMax: 254,
  nameMax: 80,
  fullNameMax: 120,
  freeTextMax: 500,
  goalsMax: 3,
  remindersMax: 5,
  photoMaxBytes: 2 * 1024 * 1024,
  photoSize: 256,
  mediaMaxBytes: 60 * 1024 * 1024,
  tutorTextMax: 500,
  ttsTextMax: 400,
  pronounceAudioB64Max: 700_000,
  pronounceMaxSecs: 15,
  micHistoryTurns: 12,
  micSessionsKept: 12,
  micMaxTurns: 9,
  micTurnAwardsPerSession: 20,
  micEndTurnsMax: 60,
  srsCardsBatchMax: 50,
  gameLogMax: 400,
  pageSizeDefault: 50,
  pageSizeMax: 200,
  // v1 (spec 07)
  /** Live reset tokens per account: a reset request beyond this sends nothing (still answers 204). */
  resetMailsPerHour: 3,
  /** NPS comment on the Concluído screen (lesson_feedback.comment CHECK). */
  feedbackCommentMax: 1000,
  /** Approved + draft questions one season test may hold. */
  seasonTestQuestionsMax: 100,
  /** Questions one AI draft call (or one MCP draft call) may create. */
  seasonTestDraftMax: 30,
  seasonTestQuestionMax: 500,
  seasonTestOptionMax: 200,
  /** Extra guidance staff may give the AI draft (pt-BR free text). */
  seasonTestInstructionsMax: 1000,
  apiTokenNameMax: 80,
  apiTokenDaysMax: 365,
} as const;

export const DURATIONS = {
  appSessionMs: 30 * DAY,
  adminSessionAbsoluteMs: 8 * HOUR,
  adminSessionIdleMs: 30 * MIN,
  mediaTokenMs: 12 * HOUR,
  /** Admin-issued reset link (POST /admin-api/users/:id/reset-link). */
  resetTokenMs: 24 * HOUR,
  /** Self-service reset link sent by e-mail (POST /api/auth/reset/request). */
  resetEmailTokenMs: HOUR,
  inviteTokenMs: 7 * DAY,
  /** Default lifetime of an API token for agents; null (no expiry) must be chosen explicitly. */
  apiTokenDefaultMs: 90 * DAY,
  lockoutMs: 15 * MIN,
  tutorBillCapS: 120,
} as const;

/**
 * Episode step numbers (spec 05 "Step order"). Since migration 0014: Intro (the intro step:
 * audio, animated orb and the episode text; 0012), the song's first pass, Take a Look … Take Action, the
 * sing-along (SING) and Take the Test (TEST, the last step). The prototype's step 3 is gone (0013: its
 * 4-10 are 3-9 here). Always use these names, never numbers. What learners read is STEP_NAMES; comments
 * still call the steps by their names before 0030 (Take a Look, Take It In…).
 */
export const STEP = {
  INTRO: 1,
  SONG: 2,
  LOOK: 3,
  DIALOG: 4,
  MIC: 5,
  LESSON: 6,
  AWAY: 7,
  ACTION: 8,
  SING: 9,
  TEST: 10,
  LAST: 10,
} as const;
/**
 * The steps' names and subtitles (spec 05 "Step names", migration 0030), in order. The app reads them from
 * the content (`steps` table → catalog); this is what the seed and a restored older backup write there.
 */
export const STEP_NAMES: readonly { name: string; pt: string }[] = [
  { name: 'Intro', pt: 'Conheça o episódio' },
  { name: 'Music', pt: 'Música do episódio' },
  { name: 'Scene', pt: 'Cena do episódio' },
  { name: 'Script', pt: 'Diálogo bilíngue' },
  { name: 'Speak Up', pt: 'Frases-chave' },
  { name: 'Insights', pt: 'Tópicos para aprender' },
  { name: 'Takeaways', pt: 'Leve com você' },
  { name: 'Hands on', pt: 'Exercícios' },
  { name: 'Sing-Along', pt: 'Cante a canção' },
  { name: 'Check Point', pt: 'Verifique o que aprendeu' },
];
/** Number of steps in an episode (the bars, "etapa N de 10", the map). */
export const STEP_COUNT = STEP.LAST;
/** First step of each group after the first ("O episódio", "Fechamento"): the step bar's gaps. */
export const STEP_GROUP_STARTS: readonly number[] = [STEP.LOOK, STEP.SING];

export const LOCKOUT_FAILED_LOGINS = 10;
export const PBKDF2_ITERATIONS = 100_000;

export const COOKIES = {
  app: 'tie_s',
  admin: 'tie_adm',
  media: 'tie_m',
  /** Prepended in production (COOKIE_PREFIX var); empty on plain-HTTP localhost. */
  securePrefix: '__Host-',
} as const;

/** Header the offline outbox sends so replayed writes are applied once. */
export const IDEMPOTENCY_HEADER = 'Idempotency-Key';

/**
 * The signed-in user id a queueable write was made for. A write the outbox kept while the session
 * was gone (401) and replays after someone else signs in on the device is refused (409), never
 * applied to the new account.
 */
export const OUTBOX_USER_HEADER = 'X-Tie-User';

/**
 * Writes the service worker may queue offline and replay later (spec 04 §5). Each one is meaningful
 * without an immediate answer, and the server applies each Idempotency-Key once (worker-core
 * idempotency()), so a replay of a write that did land is answered from the stored response.
 * Auth, AI, uploads, reports and account deletion never queue.
 */
export const OUTBOX_PATHS: readonly RegExp[] = [
  /^\/api\/progress\//,
  /^\/api\/materials\/\d+\/test\/(answers|submit)$/,
  /^\/api\/srs\/cards(\/[\w-]+\/grade)?$/,
  /^\/api\/extras\/[\w-]+\/(seen|dub)$/,
  /^\/api\/extras\/challenge$/,
  /^\/api\/karaoke\/gap$/,
  /^\/api\/game\/event$/,
  /^\/api\/me\/(profile|settings)$/,
  // v1 (spec 07): the season test saves and submit (like the episode test) and the NPS rating.
  /^\/api\/seasons\/\d+\/test\/(answers|submit)$/,
  /^\/api\/feedback\/episodes\/\d+$/,
  /^\/api\/feedback\/steps\/[\w-]+$/,
];

export const isOutboxPath = (pathname: string): boolean => OUTBOX_PATHS.some((re) => re.test(pathname));

export const PHOTO_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MEDIA_MIME = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'video/mp4',
  'video/webm',
] as const;

export const DEFAULT_TZ = 'America/Sao_Paulo';
export const DEFAULT_ASSISTANT = 'margaret';
export const DEFAULT_TERMS_VERSION = '2026-10';

/** Feature flags (feature_flags.key) the code reads. */
export const FLAGS = {
  aiEnabled: 'ai.enabled',
  freeSteps: 'dev.free_steps',
  stepFeedback: 'feedback.steps',
  storeRecordings: 'mic.store_recordings',
} as const;

/** ai_prompts.key values the AI routes read (seeded from packages/seed/prompts/*.md). */
export const AI_PROMPT_KEYS = {
  tutor: 'tutor_system',
  report: 'report_system',
  /** Season test drafting (tie-admin, spec 07). Falls back to a built-in template when the row is missing. */
  seasonTestDraft: 'season_test_draft',
} as const;

/** plans.features keys the code reads (truthy = the plan has it). */
export const PLAN_FEATURES = {
  /** Extras with premium=1 (content file extra/{id}.json answers 403 plan_required without it). */
  premiumExtras: 'premium_extras',
  hd: 'hd',
} as const;

/** app_settings keys the code reads. */
export const SETTINGS = {
  contentCurrent: 'content.current',
  retentionTranscriptsDays: 'retention.transcripts_days',
  termsVersion: 'terms.version',
  modelTutor: 'ai.model.tutor',
  modelTutorFallback: 'ai.model.tutor_fallback',
  modelAsr: 'ai.model.asr',
  modelTts: 'ai.model.tts',
  modelGuard: 'ai.model.guard',
  /** JSON BackupConfig (contracts/backups.ts): the automatic backup schedule of tie-admin. */
  backupConfig: 'backup.config',
  /** ElevenLabs API key, sealed (worker-core secrets.ts): never returned by any API. */
  elevenKey: 'voice.eleven.key',
  /** JSON {assistantKey: voiceId} of the cloned voices. */
  elevenVoices: 'voice.eleven.voices',
  /** ElevenLabs model id (ELEVEN_MODELS). */
  elevenModel: 'voice.eleven.model',
  /** PROD (spec 05 "Paid AI providers"): Anthropic API key, sealed like the ElevenLabs one. */
  aiKeyAnthropic: 'ai.key.anthropic',
  /** OpenAI API key, sealed. */
  aiKeyOpenai: 'ai.key.openai',
  /** Google (Gemini) API key, sealed: the captions of the YouTube scenes (spec 05 "Scene captions"). */
  aiKeyGoogle: 'ai.key.google',
  /** PROD (spec 05 "Own SMTP server"): JSON SmtpConfig (contracts/mail.ts), without the password. */
  mailSmtp: 'mail.smtp',
  /** The SMTP password, sealed: no API returns it, the settings list included. */
  mailSmtpPassword: 'mail.smtp.password',
} as const;

/**
 * PROD (spec 05 "Paid AI providers"): a model id names its provider. "@cf/…" runs on Workers AI (as
 * before); "anthropic:<id>" on the Claude API and "openai:<id>" on the OpenAI API, with the keys
 * saved in Configurações → IA.
 */
export const AI_MODEL_ID_RE =
  /^(?:@cf\/[A-Za-z0-9._-]+\/[A-Za-z0-9._:-]{1,120}|anthropic:[A-Za-z0-9._-]{1,80}|openai:[A-Za-z0-9._:-]{1,80})$/;
export type AiProvider = 'workers' | 'anthropic' | 'openai';
export const aiProviderOf = (model: string): AiProvider =>
  model.startsWith('anthropic:') ? 'anthropic' : model.startsWith('openai:') ? 'openai' : 'workers';
/** The Claude models offered in the admin (current generation). Opus 5.5 is the recommended one. */
export const CLAUDE_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;
/** OpenAI chat models offered without a key test (the test adds every model the key can use). */
export const OPENAI_MODELS = ['gpt-6-astra', 'gpt-6.1-sol', 'gpt-6-luna'] as const;
/** OpenAI speech-to-text offered without a key test. */
export const OPENAI_ASR_MODELS = ['gpt-transcribe'] as const;
/** Gemini models that watch a YouTube link, tried in this order (the next when one is gone or busy). */
export const GEMINI_VIDEO_MODELS = ['gemini-4-hydrogen', 'gemini-3.6-flash'] as const;
/**
 * ai.model.tts value: every app audio speaks through ElevenLabs (a line without a voice of its own uses
 * the default lesson voice of Configurações → Vozes); Workers AI only when ElevenLabs fails.
 */
export const TTS_ELEVEN = 'elevenlabs';

export const DEFAULT_MODELS = {
  tutor: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  // The one retry when the tutor fails: small and fast (21B MoE, ~3.6B active), JSON-schema
  // response_format, and another model family than the tutor. It answers in the chat-completions
  // shape and reasons before it answers; worker-core's aiRunner (services/llm.ts) handles both.
  tutorFallback: '@cf/openai/gpt-oss-20b',
  asr: '@cf/openai/whisper-large-v3-turbo',
  tts: '@cf/deepgram/aura-1',
  guard: '@cf/meta/llama-guard-3-8b',
} as const;

// ---------- v1 (spec 07) ----------

/** Season test defaults (seasons.test_pass_pct / test_question_count column defaults). */
export const SEASON_TEST = {
  passPctDefault: 70,
  questionCountDefault: 20,
} as const;

/**
 * Certificate verification codes: 'TIE-XXXX-XXXX' over an alphabet without look-alikes (no 0/O,
 * 1/I/L, U/V). 8 random characters of 29 ≈ 2^38: unguessable enough for a public lookup that is
 * also rate limited. ids.ts certificateCode() makes one.
 */
export const CERT_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTWXYZ23456789';
export const CERT_CODE_PREFIX = 'TIE';
export const CERT_CODE_RE = /^TIE-[ABCDEFGHJKMNPQRSTWXYZ2-9]{4}-[ABCDEFGHJKMNPQRSTWXYZ2-9]{4}$/;
/** Student-app hash route of the public verification page: `${APP_ORIGIN}/#/certificado/<code>`. */
export const CERT_VERIFY_ROUTE = 'certificado';
/**
 * R2 key of a certificate's cached PDF. Under users/{uid}/ so account deletion (purgeUserObjects)
 * removes it with the rest of the learner's objects.
 */
export const certificateR2Key = (userId: string, certId: string): string => `users/${userId}/certs/${certId}.pdf`;

/** Hash route the reset e-mail links to: `${APP_ORIGIN}/#/entrar?reset=<token>` (ResetForm consumes it). */
export const RESET_LINK_ROUTE = 'entrar';

/** Plaintext API tokens start with this (helps secret scanners); the rest is randomToken(32). */
export const API_TOKEN_PREFIX = 'tie_pat_';
/** api_tokens.token_prefix: the first characters kept for display. */
export const API_TOKEN_DISPLAY_LEN = 12;
/** audit_log.actor_role for writes made through an API token (actor_user_id = the token's creator). */
export const AUDIT_AGENT_ROLE = 'agent';

/** Deepgram Aura speakers per assistant; /api/tts only accepts these. */
export const TTS_SPEAKERS: Readonly<Record<string, string>> = {
  margaret: 'asteria',
  robert: 'orion',
  rebecca: 'luna',
  zach: 'arcas',
  barbara: 'athena',
};

// ---------- Backups (tie-admin, docs/MCP.md § Backup) ----------

/**
 * Database backups: a gzip JSON dump of D1 tables in R2 under BACKUP_R2_PREFIX, indexed in the
 * backups table. 'content' holds the course (what a restore can put back), 'full' every table
 * except the ones below.
 */
export const BACKUP = {
  formatName: 'tie-backup',
  formatVersion: 1,
  /** Rows read per query while dumping a table. */
  pageRows: 2000,
  /** Max size of one JSON chunk bound to a restore statement (D1 caps a value at 2 MB). */
  restoreChunkBytes: 800_000,
  keepMin: 1,
  keepMax: 365,
  noteMax: 200,
} as const;
export const BACKUP_R2_PREFIX = 'backups/';

/**
 * Never dumped: short-lived secrets and caches (sessions, one-time tokens, idempotency replays),
 * the backup index itself and SQLite/D1 internals (matched by prefix in lib/backups).
 */
export const BACKUP_EXCLUDED_TABLES: readonly string[] = [
  'sessions',
  'one_time_tokens',
  'idempotency_keys',
  'backups',
  'd1_migrations',
  '_episode_split',
];

// ---------- ElevenLabs voices (Configurações → Vozes) ----------

/** ElevenLabs TTS models offered in the admin: Turbo/Flash v2.5 answer fastest, Multilingual v2 sounds richest. */
export const ELEVEN_MODELS = ['eleven_turbo_v2_5', 'eleven_flash_v2_5', 'eleven_multilingual_v2'] as const;
export type ElevenModel = (typeof ELEVEN_MODELS)[number];
export const ELEVEN_DEFAULT_MODEL: ElevenModel = 'eleven_turbo_v2_5';
/** An ElevenLabs voice id (cloned, premade or added from the Voice Library). */
export const ELEVEN_VOICE_ID_RE = /^[A-Za-z0-9]{8,40}$/;
/**
 * PROD (spec 05 "Lesson voices"): key of the course's narration voice in the voices setting, next to the
 * assistants' keys. The narration reads what no character says: vocabulary, Mic phrases, Take Away…
 */
export const ELEVEN_NARRATOR_KEY = 'narrator';
/** PROD (0018): the extras an episode can offer at its end (Culture, Mic, FLIX). */
export const EPISODE_EXTRAS = ['five', 'lead', 'out'] as const;
export type EpisodeExtraKey = (typeof EPISODE_EXTRAS)[number];
/** Name and subtitle of each extra's card (0030; the cards themselves are content, `extrasCards`). */
export const EPISODE_EXTRA_NAMES: Readonly<Record<EpisodeExtraKey, { name: string; pt: string }>> = {
  five: { name: 'Culture', pt: 'Cultura para facilitar o uso do idioma' },
  lead: { name: 'Mic', pt: 'Conversa com o personagem' },
  out: { name: 'FLIX', pt: 'Histórias extras em desenho animado' },
};
/**
 * PROD (spec 05 "Default lesson voice"): key of the voice every lesson audio without a voice of its own
 * uses (Configurações → Vozes → "Voz padrão das aulas"), and the one tried when a chosen voice fails.
 */
export const ELEVEN_DEFAULT_KEY = 'default';
/**
 * PROD (spec 05 "Extras voices"): key of the course's Take Some Extras voice (Configurações → Vozes →
 * "Voz dos extras"): who speaks in an episode's extras when the episode sets no extras voice.
 */
export const ELEVEN_EXTRAS_KEY = 'extras';
/** The /api/tts role of the narration (any other role is a character's name). */
export const TTS_NARRATOR_ROLE = 'narrator';
/** The narration of one step ("narrator@5"), so each step of a lesson can read with its own voice. */
export const narratorRole = (step?: number | null): string =>
  step ? TTS_NARRATOR_ROLE + '@' + String(step) : TTS_NARRATOR_ROLE;
/** PROD (spec 05 "Extras voices"): Take Some Extras audio ("extras", or "extras:Margaret" for a character). */
export const TTS_EXTRAS_ROLE = 'extras';
export const extrasRole = (who?: string | null): string =>
  who?.trim() ? `${TTS_EXTRAS_ROLE}:${who.trim()}` : TTS_EXTRAS_ROLE;
/** A /api/tts role: the narration (of a step, when it names one), the extras, or a character. */
export function parseRole(role: string): { narrator: boolean; step: number | null; who: string; extras: boolean } {
  if (role === TTS_EXTRAS_ROLE || role.startsWith(`${TTS_EXTRAS_ROLE}:`)) {
    return { narrator: false, step: null, who: role.slice(TTS_EXTRAS_ROLE.length + 1), extras: true };
  }
  const [base = '', s] = role.split('@');
  const narrator = base === TTS_NARRATOR_ROLE;
  const step = narrator && s && /^[0-9]{1,2}$/.test(s) ? Number(s) : null;
  return { narrator, step, who: narrator ? '' : role, extras: false };
}
/** Voice sample for Instant Voice Clone: an audio file up to this size. */
export const ELEVEN_SAMPLE_MAX_BYTES = 10 * 1024 * 1024;
export const ELEVEN_SAMPLE_MIME = [
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
  'audio/ogg',
  'audio/webm',
] as const;
