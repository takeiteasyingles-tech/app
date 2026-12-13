import assert from 'node:assert/strict';
import test from 'node:test';
import { releaseOptions, releaseScope } from './ship-scope.mjs';

test('isolated screen or route edits target their owner', () => {
  assert.deepEqual(releaseScope(['apps/admin/web/src/screens/fundadores/Founders.tsx', 'docs/DEPLOY.md']), ['admin']);
  assert.deepEqual(releaseScope(['apps/app/web/src/screens/maggie/Maggie.tsx', 'apps/app/worker/src/routes/mic.ts']), [
    'app',
  ]);
  assert.deepEqual(releaseScope(['docs/DEPLOY.md']), []);
});
test('cross-worker moves, mail, contracts and unknown paths include both', () => {
  for (const paths of [
    ['apps/admin/web/a.ts', 'apps/app/web/a.ts'],
    ['apps/app/worker/src/mail/resend.ts'],
    ['packages/shared/src/contracts/admin.ts'],
    ['package-lock.json'],
    ['new/file'],
  ]) {
    assert.deepEqual(releaseScope(paths).sort(), ['admin', 'app']);
  }
});
test('invalid base or misspelt preview cannot start a release', () => {
  for (const arg of ['--plna', '--since=HEAD', '--since=', '--since=-a']) assert.throws(() => releaseOptions([arg]));
  assert.deepEqual(releaseOptions(['--plan', '--since=1234abc']), { plan: true, since: '1234abc' });
});
