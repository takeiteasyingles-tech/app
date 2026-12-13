import type { RateLimitBinding } from '@tie/shared/contracts';
import type { SessionInfo } from './auth/sessions';
import type { Services } from './services/registry';

/** Bindings, secrets and vars shared by tie-app and tie-admin (see wrangler.jsonc of each app). */
export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  AI: Ai;
  ASSETS: Fetcher;
  RL_AUTH: RateLimit;
  RL_AI: RateLimit;
  RL_API: RateLimit;
  RL_UPLOAD: RateLimit;
  // Secrets
  TURNSTILE_SECRET: string;
  MEDIA_TOKEN_KEY: string;
  IP_HASH_SALT: string;
  // Vars
  TURNSTILE_SITEKEY: string;
  /** Canonical origin, e.g. https://tie-app.example.workers.dev (no trailing slash). */
  APP_ORIGIN: string;
  /** Cookie name prefix. Unset → `__Host-`; set to '' for plain-HTTP localhost. */
  COOKIE_PREFIX?: string;
  // v1 (spec 07): transactional e-mail through Resend, used while no own SMTP server is on
  // (Configurações → E-mail, services/smtpSettings.ts).
  /** Secret. Unset → the e-mail is logged to the console instead of sent (local dev, tests). */
  RESEND_API_KEY?: string;
  /** Var. Sender, e.g. 'Take It Easy <no-reply@example.com>' (a domain verified in Resend). */
  MAIL_FROM?: string;
  // ElevenLabs TTS for assistants with a cloned voice (tie-app only).
  /** Secret. Unset → every assistant uses the Workers AI voice. */
  ELEVENLABS_API_KEY?: string;
  /** Optional fallbacks for the keys saved in the admin (Configurações → IA). */
  ANTHROPIC_API_KEY?: string;
  OPENAI_API_KEY?: string;
  GEMINI_API_KEY?: string;
  /** Var. JSON {assistantKey: voiceId}, e.g. '{"margaret":"abc123"}'. */
  ELEVENLABS_VOICES?: string;
  /** Var. ElevenLabs model id; default eleven_turbo_v2_5. */
  ELEVENLABS_MODEL?: string;
}

export type Audience = 'app' | 'admin';

export interface AppVariables {
  requestId: string;
  services: Services;
  /** Set by loadSession / requireUser / requireRole. */
  session?: SessionInfo;
}

/** Hono generic for every route module: `new Hono<AppEnv>()`. */
export interface AppEnv {
  Bindings: Env;
  Variables: AppVariables;
}

export type { RateLimitBinding };
