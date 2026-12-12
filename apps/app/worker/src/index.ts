// tie-app Worker. Static Assets serve the PWA; this runs only for /api/*, /m/* and / (run_worker_first),
// where routes/home.ts picks the course home (visitors) or the app shell (learners).
import { appApi, isOutboxPath } from '@tie/shared';
import { upgradeApiPath } from '@tie/shared/legacy';
import { type AppEnv, createApp, type Env, fail, idempotency, type ServiceFactories } from '@tie/worker-core';
import type { Hono } from 'hono';
import { reconcileAgentUsage } from './ai/agentUsage';
import { quotaFactory } from './ai/quota';
import { awardFactory } from './game';
import { runRetention } from './retention';
import ai from './routes/ai';
import auth from './routes/auth';
import certificates from './routes/certificates';
import content, { contentServiceFactory } from './routes/content';
import extras from './routes/extras';
import feedback from './routes/feedback';
import founders from './routes/founders';
import game from './routes/game';
import home from './routes/home';
import materials from './routes/materials';
import me from './routes/me';
import media from './routes/media';
import mic from './routes/mic';
import progress from './routes/progress';
import reports from './routes/reports';
import seasons from './routes/seasons';
import srs from './routes/srs';
import uploads from './routes/uploads';
import { srsServiceFactory } from './services/srs.impl';

const MULTIPART = new Set([`POST ${appApi.me.photoUpload.path}`]);

/** Real implementations for every worker-core service (I1); nothing resolves to a stub. */
export const appServices = {
  award: awardFactory,
  srs: srsServiceFactory,
  quota: quotaFactory,
  content: contentServiceFactory,
} satisfies Required<ServiceFactories>;

const app = createApp({
  multipart: (path, method) => MULTIPART.has(`${method} ${path}`),
  services: appServices,
});

// The offline outbox's writes are applied once per Idempotency-Key (spec 06 "Offline outbox").
app.use('/api/*', idempotency({ applies: (path) => isOutboxPath(path) }));

// GET /api/health is answered by routes/ai (S7).
const slices: Hono<AppEnv>[] = [
  home,
  auth,
  founders,
  me,
  uploads,
  progress,
  materials,
  seasons,
  certificates,
  feedback,
  srs,
  extras,
  game,
  mic,
  ai,
  reports,
  content,
  media,
];
for (const routes of slices) app.route('/', routes);

// Unmatched API and media paths get the error envelope; anything else (only reachable if the asset
// routing changes) falls through to the static assets.
app.all('*', (c) => {
  const p = c.req.path;
  if (p.startsWith('/api/') || p === '/api' || p.startsWith('/m/')) throw fail('not_found');
  return c.env.ASSETS.fetch(c.req.raw);
});

/** Writes queued offline before the rename of migration 0025 still arrive under their old path. */
function currentRequest(req: Request): Request {
  const url = new URL(req.url);
  const path = upgradeApiPath(url.pathname);
  if (path === url.pathname) return req;
  url.pathname = path;
  return new Request(url, req);
}

export default {
  fetch: (req, env, ctx) => app.fetch(currentRequest(req), env, ctx),
  // triggers.crons in wrangler.jsonc: the daily retention run (retention.ts) and the reconcile of
  // ElevenLabs agent conversations still open (ai/agentUsage.ts).
  scheduled(controller, env, ctx) {
    ctx.waitUntil(runRetention(env, controller.scheduledTime));
    ctx.waitUntil(reconcileAgentUsage(env, controller.scheduledTime).catch((err) => console.error(err)));
  },
} satisfies ExportedHandler<Env>;
