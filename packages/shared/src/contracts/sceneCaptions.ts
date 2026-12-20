import { z } from 'zod';
import { CaptionLine } from '../content/schema';
import { YOUTUBE_ID_RE } from '../domain/youtube';
import { endpoint } from './http';

// Episode editor → 3 · Take a Look (tie-admin, permission content.edit, PROD, spec 05 "Scene captions"):
// captions in English with their pt-BR translation, written by Google's Gemini from the public YouTube
// link (it watches the video; YouTube does not hand out caption text). Needs the Google key saved in
// Configurações → Provedores de IA. Nothing is saved: the editor puts the lines in its draft for staff
// to review and save. When the AI cannot run the answer is source 'demo' with no lines and the reason.

export const SceneCaptionsBody = z.strictObject({
  video: z.string().regex(YOUTUBE_ID_RE),
  /** Context that helps with names and spelling: the episode's title, characters and typed dialogue. */
  title: z.string().trim().max(200).optional(),
  cast: z.array(z.string().max(60)).max(40).optional(),
  script: z.array(z.string().max(400)).max(200).optional(),
});
export type SceneCaptionsBody = z.infer<typeof SceneCaptionsBody>;

export const SceneCaptionsProblem = z.enum([
  'ai_off', // ai.enabled is off
  'no_key', // no Google key saved
  'key_refused', // Google refused the key
  'quota', // the Google account is out of quota
  'video', // the video is private, unlisted, age-restricted or gone
  'failed', // Google did not answer, or not in the expected shape
]);
export type SceneCaptionsProblem = z.infer<typeof SceneCaptionsProblem>;

export const SceneCaptionsRes = z.object({
  source: z.enum(['ia', 'demo']),
  /** The video the lines belong to. */
  video: z.string(),
  /** Why there are no lines, when the AI could not run. */
  problem: SceneCaptionsProblem.nullable(),
  /** With 'failed': what Google answered, for support (its HTTP status and message). */
  detail: z.string().optional(),
  /** Empty with source 'ia' = the video has no speech. */
  lines: z.array(CaptionLine),
});
export type SceneCaptionsRes = z.infer<typeof SceneCaptionsRes>;

// Extra editor → Roteiro (PROD, spec 05 "Extra video from YouTube"): the same AI watches the Extra's
// YouTube video and writes its script: who says each line (one of the cast when it can tell), the
// line in English and pt-BR, and when it is heard. Nothing is saved: the lines replace the editor's
// draft for staff to review and save.
export const ExtraLinesBody = SceneCaptionsBody;
export type ExtraLinesBody = SceneCaptionsBody;

export const TimedExtraLine = z.object({
  who: z.string(),
  en: z.string(),
  pt: z.string(),
  t: z.number().min(0),
  end: z.number().min(0),
});
export type TimedExtraLine = z.infer<typeof TimedExtraLine>;

export const ExtraLinesRes = SceneCaptionsRes.extend({ lines: z.array(TimedExtraLine) });
export type ExtraLinesRes = z.infer<typeof ExtraLinesRes>;

export const adminSceneCaptionsApi = {
  run: endpoint({
    method: 'POST',
    path: '/admin-api/ai/scene-captions',
    access: 'staff',
    perm: 'content.edit',
    body: SceneCaptionsBody,
    res: SceneCaptionsRes,
    rateLimit: 'RL_AI',
  }),
  extraLines: endpoint({
    method: 'POST',
    path: '/admin-api/ai/extra-lines',
    access: 'staff',
    perm: 'content.edit',
    body: ExtraLinesBody,
    res: ExtraLinesRes,
    rateLimit: 'RL_AI',
  }),
} as const;
