// S3 Trilha: /api/materials/:n/test/* (an episode's Take the Test: answers and submit). Mounted at '/' by
// worker/src/index.ts, so paths are absolute (appApi.materials.*.path). Logic lives in ../learning.
import { MaterialsParams, materialsApi, type Ok, TestAnswersBody, type TestResult, TestSubmitBody } from '@tie/shared';
import { type AppEnv, rateLimit, requireUser, vJson, vParam } from '@tie/worker-core';
import { Hono } from 'hono';
import { depsFrom } from '../learning/deps';
import { saveAnswers, submitTest } from '../learning/episodeTest';

const routes = new Hono<AppEnv>();

routes.use('/api/materials/*', requireUser(), rateLimit('RL_API'));

routes.put(materialsApi.testAnswers.path, vParam(MaterialsParams), vJson(TestAnswersBody), async (c) =>
  c.json((await saveAnswers(depsFrom(c), c.req.valid('param').n, c.req.valid('json'))) satisfies Ok),
);

routes.post(materialsApi.testSubmit.path, vParam(MaterialsParams), vJson(TestSubmitBody), async (c) =>
  c.json((await submitTest(depsFrom(c), c.req.valid('param').n, c.req.valid('json'))) satisfies TestResult),
);

export default routes;
