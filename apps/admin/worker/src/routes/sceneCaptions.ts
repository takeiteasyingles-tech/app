// POST /admin-api/ai/scene-captions (content.edit): bilingual captions of a YouTube scene, written by
// Gemini from its public link; POST /admin-api/ai/extra-lines: the same for an Extra's script, with who
// says each line (contracts/sceneCaptions.ts, worker-core services/gemini.ts). Read-only:
// nothing is stored, so there is no audit row; the editor saves the lines through the usual episode
// update, which is audited.
import { adminApi, type ExtraLinesRes, FLAGS, type SceneCaptionsProblem, type SceneCaptionsRes } from '@tie/shared';
import { castNameOf } from '@tie/shared/domain/captions';
import { type AppEnv, geminiCaptions, isEnabled, ProviderError, readProviderKeys } from '@tie/worker-core';
import { Hono } from 'hono';
import { bodyOf, route } from '../lib/http';

const routes = new Hono<AppEnv>();
const api = adminApi.sceneCaptions;

/** Google's HTTP status as something staff can act on. */
function problemOf(err: unknown): SceneCaptionsProblem {
  const status = err instanceof ProviderError ? err.status : undefined;
  if (status === 401) return 'key_refused';
  if (status === 429) return 'quota';
  // With a good key, a refused request is about the only thing that varies in it: the video.
  if (status === 400 || status === 403) return 'video';
  return 'failed';
}

/** What Google answered when the reason above says too little. The key never appears in its messages. */
function detailOf(err: unknown): string | undefined {
  if (problemOf(err) !== 'failed') return undefined;
  const status = err instanceof ProviderError ? err.status : undefined;
  return `${status ? `${status} ` : ''}${err instanceof Error ? err.message : String(err)}`.slice(0, 200);
}

route(routes, api.run, async (c) => {
  const { video, ...context } = await bodyOf(c, api.run.body);
  const demo = (problem: SceneCaptionsProblem, detail?: string): SceneCaptionsRes => ({
    source: 'demo',
    video,
    problem,
    ...(detail ? { detail } : {}),
    lines: [],
  });
  if (!(await isEnabled(c.env.DB, FLAGS.aiEnabled))) return c.json(demo('ai_off'));
  const { google } = await readProviderKeys(c.env);
  if (!google) return c.json(demo('no_key'));
  try {
    const lines = await geminiCaptions(google, video, context);
    return c.json({ source: 'ia', video, problem: null, lines } satisfies SceneCaptionsRes);
  } catch (err) {
    console.error(
      JSON.stringify({
        level: 'error',
        msg: 'scene captions failed',
        video,
        error: err instanceof Error ? err.message.slice(0, 300) : String(err),
      }),
    );
    return c.json(demo(problemOf(err), detailOf(err)));
  }
});

route(routes, api.extraLines, async (c) => {
  const { video, ...context } = await bodyOf(c, api.extraLines.body);
  const demo = (problem: SceneCaptionsProblem, detail?: string): ExtraLinesRes => ({
    source: 'demo',
    video,
    problem,
    ...(detail ? { detail } : {}),
    lines: [],
  });
  if (!(await isEnabled(c.env.DB, FLAGS.aiEnabled))) return c.json(demo('ai_off'));
  const { google } = await readProviderKeys(c.env);
  if (!google) return c.json(demo('no_key'));
  try {
    const cast = context.cast ?? [];
    const lines = (await geminiCaptions(google, video, { ...context, speakers: true })).map((l) => ({
      who: castNameOf(l.who, cast),
      en: l.en,
      pt: l.pt,
      t: l.t,
      end: l.end,
    }));
    return c.json({ source: 'ia', video, problem: null, lines } satisfies ExtraLinesRes);
  } catch (err) {
    console.error(
      JSON.stringify({
        level: 'error',
        msg: 'extra lines failed',
        video,
        error: err instanceof Error ? err.message.slice(0, 300) : String(err),
      }),
    );
    return c.json(demo(problemOf(err), detailOf(err)));
  }
});

export default routes;
