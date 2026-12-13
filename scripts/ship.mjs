// `npm run ship [-- --full] [--gates-only] [--ack-unmerged]`: the pre-deploy checks of docs/DEPLOY.md and
// the deploy of both Workers, with the independent steps running at the same time.
//
//   1. Git guard: on main, clean, in sync with origin, no branch holding unmerged work, no pending
//      remote migration (CLAUDE.md "Git" rules; migrations go first, by hand, see DEPLOY.md).
//   2. Gates, in parallel: typecheck, module map, build, Workers AI model check. With --full also the
//      unit tests, e2e (slot 7, --force-seed) and the cross-worker smoke (slot 8).
//   3. Deploy selected Workers (--since=<deployed SHA> or both by default), only when every gate passed.
//
// Logs go to tools/e2e/out/ship/<step>.log (git-ignored). Nothing here weakens a gate: it only stops
// waiting for one step to finish before it starts the next.
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { releaseOptions, releaseScope } from './ship-scope.mjs';

const { since, plan } = releaseOptions(process.argv.slice(2));
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const LOGS = join(ROOT, 'tools', 'e2e', 'out', 'ship');
const args = new Set(process.argv.slice(2));
const gatesOnly = args.has('--gates-only');
const full = args.has('--full');
const ackUnmerged = args.has('--ack-unmerged');
const isWin = process.platform === 'win32';

mkdirSync(LOGS, { recursive: true });

function findGit() {
  const probe = spawnSync('git', ['--version'], { shell: isWin });
  if (probe.status === 0) return 'git';
  const base = join(process.env.LOCALAPPDATA ?? '', 'GitHubDesktop');
  if (existsSync(base)) {
    const dirs = readdirSync(base)
      .filter((d) => d.startsWith('app-'))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const last = dirs.at(-1);
    if (last) return join(base, last, 'resources', 'app', 'git', 'cmd', 'git.exe');
  }
  return 'git';
}
const GIT = findGit();

function sh(cmd, cmdArgs, cwd = ROOT) {
  const r = spawnSync(cmd, cmdArgs, { cwd, encoding: 'utf8', shell: isWin && cmd === 'npx' });
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() };
}

function fail(msg) {
  console.error(`\n✖ ${msg}`);
  process.exit(1);
}

function git(...cmdArgs) {
  const result = spawnSync(GIT, cmdArgs, { cwd: ROOT, encoding: 'utf8' });
  if (result.status !== 0) fail(result.stderr || `Falha no Git: ${cmdArgs[0]}`);
  return result.stdout;
}

function targets() {
  if (!since && !plan) return ['app', 'admin'];
  const base = git('rev-parse', '--verify', `${since ?? 'HEAD'}^{commit}`).trim();
  git('merge-base', '--is-ancestor', base, 'HEAD');
  const files = git('diff', '--no-renames', '--name-only', '-z', base, ...(plan ? [] : ['HEAD']), '--').split('\0');
  if (plan) files.push(...git('ls-files', '--others', '--exclude-standard', '-z').split('\0'));
  return releaseScope(files.filter(Boolean));
}

function guard() {
  console.log('Verificando o git e as migrações…');
  const branch = sh(GIT, ['rev-parse', '--abbrev-ref', 'HEAD']).out;
  if (branch !== 'main') fail(`Publique só a partir da main (você está em "${branch}").`);
  git('fetch', '--all', '--prune');
  const dirty = sh(GIT, ['status', '--porcelain']).out;
  if (dirty) fail(`Há alterações sem commit:\n${dirty}`);
  const ahead = sh(GIT, ['rev-list', '--left-right', '--count', 'origin/main...main']).out.split(/\s+/);
  if (ahead[0] !== '0' || ahead[1] !== '0')
    fail(`main e origin/main diferem (atrás ${ahead[0]}, à frente ${ahead[1]}). Faça pull/push antes.`);
  const unmerged = sh(GIT, ['branch', '-a', '--no-merged', 'main']).out;
  if (unmerged && !ackUnmerged) {
    fail(
      `Ramos com trabalho que não está na main:\n${unmerged}\nIncorpore-os na main ou, se já foram superados, rode de novo com --ack-unmerged.`,
    );
  }
  const mig = sh('npx', ['wrangler', 'd1', 'migrations', 'list', 'tie-db', '--remote'], join(ROOT, 'apps', 'app'));
  if (!mig.ok) fail(`Não consegui listar as migrações remotas:\n${mig.out.slice(-1500)}`);
  if (!/No migrations to apply/i.test(mig.out)) {
    fail(
      `Há migrações pendentes no banco de produção. Aplique antes (DEPLOY.md, "Updating later"):\n  cd apps/app; npx wrangler d1 migrations apply tie-db --remote\n\n${mig.out.slice(-1500)}`,
    );
  }
}

/** Runs one step, logging to its own file. Resolves with {name, ok, ms}. */
function step(name, cmd, cmdArgs, cwd = ROOT) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const log = createWriteStream(join(LOGS, `${name}.log`));
    const child = spawn(cmd, cmdArgs, { cwd, shell: isWin, windowsHide: true });
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    child.on('error', (e) => log.write(`\nspawn error: ${e.message}\n`));
    child.on('close', (code) => {
      log.end();
      const ms = Date.now() - t0;
      console.log(`${code === 0 ? '✔' : '✖'} ${name} (${(ms / 1000).toFixed(0)}s)`);
      resolve({ name, ok: code === 0, ms });
    });
  });
}

function tail(name) {
  try {
    return readFileSync(join(LOGS, `${name}.log`), 'utf8')
      .split('\n')
      .slice(-40)
      .join('\n');
  } catch {
    return '(sem log)';
  }
}

async function main() {
  const t0 = Date.now();
  if (!plan) guard();
  const revision = git('rev-parse', 'HEAD').trim();
  const workers = targets();
  console.log('Workers:', workers.map((w) => `tie-${w}`).join(', ') || 'nenhum');
  if (plan || !workers.length) return;

  // Default (owner's call, 2026-12-13): a deploy only builds and checks what breaks a deploy (types, the
  // module map, the AI model ids). The test battery (unit tests, the 212 e2e specs, the cross-worker
  // smoke: ~35 min) runs only with --full.
  console.log(full ? '\nRodando as verificações e a bateria de testes…' : '\nRodando as verificações rápidas…');
  const gates = await Promise.all([
    step('typecheck', 'npm', ['run', 'typecheck']),
    step('modules', 'node', ['scripts/modules.mjs', '--check']),
    step('scope', 'node', ['--test', 'scripts/ship-scope.test.mjs']),
    step('build', 'npm', ['run', 'build', ...workers.flatMap((w) => ['-w', `@tie/${w}`])]),
    step('check-models', 'npm', ['run', 'check:models', '-w', '@tie/app']),
    ...(full
      ? [
          step('test', 'npm', ['test']),
          // The two browser gates run one after the other: two Chromiums plus the unit tests at once
          // exhausted memory and crashed the smoke's browser ("Target crashed").
          (async () => {
            const e2e = await step('e2e', 'npm', ['run', 'e2e', '--', '--force-seed']);
            return [e2e, await step('smoke', 'npm', ['run', 'smoke:full'])];
          })(),
        ]
      : []),
  ]).then((r) => r.flat());
  const bad = gates.filter((g) => !g.ok);
  if (bad.length) {
    for (const g of bad)
      console.error(`\n--- ${g.name}: últimas linhas (${join(LOGS, `${g.name}.log`)}) ---\n${tail(g.name)}`);
    fail(`Verificação falhou: ${bad.map((g) => g.name).join(', ')}. Nada foi publicado.`);
  }
  if (gatesOnly) {
    console.log(
      `\n✔ Todas as verificações passaram em ${((Date.now() - t0) / 1000).toFixed(0)}s. (--gates-only: nada publicado)`,
    );
    return;
  }

  if (git('rev-parse', 'HEAD').trim() !== revision || git('status', '--porcelain').trim())
    fail('O código mudou durante a validação. Rode novamente.');
  console.log('Publicando', revision);
  const deploys = await Promise.all(
    workers.map((w) => step(`deploy-${w}`, 'npx', ['wrangler', 'deploy'], join(ROOT, 'apps', w))),
  );
  const badDeploy = deploys.filter((d) => !d.ok);
  if (badDeploy.length) {
    for (const d of badDeploy) console.error(`\n--- ${d.name} ---\n${tail(d.name)}`);
    fail(`Publicação falhou: ${badDeploy.map((d) => d.name).join(', ')}. Se só um subiu, publique o outro de novo.`);
  }
  console.log(`\n✔ Publicado em ${((Date.now() - t0) / 1000).toFixed(0)}s. Logs em ${LOGS}`);
}

main();
