import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const read = (path) => readFileSync(path, 'utf8');
const [selected, option] = process.argv.slice(2);
const focused = selected && selected !== '--check';
const items = new Map();
for (const app of ['admin', 'app']) {
  const area = app === 'app' ? 'aluno' : 'admin';
  if (focused && !selected.startsWith(`${area}/`)) continue;
  const root = `apps/${app}`;
  const screens = `${root}/web/src/screens`;
  const registry = read(`${screens}/registry.ts`);
  const entries = [
    ...registry.matchAll(
      /^\s*(\w+):\s*\{\s*(?:load|component):\s*(?:m|lazy)\(\(\) => import\(['"]\.\/([^/]+)\/(\w+)['"]\)/gm,
    ),
  ];
  if (app === 'admin') entries.push(['', 'login/convite', 'entrada', 'Login']);
  const dirs = new Set(entries.map((m) => m[2]));
  for (const dir of dirs) {
    if (focused && selected !== `${area}/${dir}`) continue;
    const folder = `${screens}/${dir}`;
    const meta = JSON.parse(read(`${folder}/module.json`));
    const id = `${area}/${dir}`;
    const routes = entries.filter((m) => m[2] === dir);
    const files = [...new Set(routes.map((m) => `${folder}/${m[3]}.tsx`))];
    const api = meta.api.map((n) => `${root}/worker/src/routes/${n}.ts`);
    const contracts = meta.contracts.map((n) => `packages/shared/src/contracts/${n}.ts`);
    const tests = meta.tests.map(
      (n) =>
        [`${root}/worker/test/`, `${root}/web/test/`, `${root}/worker/src/`]
          .map((p) => `${p}${n}.test.ts`)
          .find(existsSync) ?? `${n}.test.ts`,
    );
    const shared = (meta.shared ?? []).map((n) => `${screens}/${n}`);
    shared.push(...(meta.dependencies ?? []));
    const browser = meta.e2e ? `tools/e2e/specs/${meta.e2e}.spec.ts` : 'tools/e2e/src/fullSmoke.ts';
    for (const path of [...files, ...api, ...contracts, ...tests, ...shared, browser])
      if (!existsSync(path)) throw Error(`${id} → ${path}`);
    items.set(id, {
      app,
      folder,
      label: meta.label,
      routes: routes.map((m) => m[1]),
      files,
      api,
      contracts,
      shared,
      tests,
      browser,
    });
  }
  if (focused) continue;
  if (entries.length !== (registry.match(/import\(/g) ?? []).length + Number(app === 'admin'))
    throw Error(`Registro de telas incompleto: ${app}`);
  for (const dir of readdirSync(screens))
    if (existsSync(`${screens}/${dir}/module.json`) && !dirs.has(dir)) throw Error(`Sem rota: ${dir}`);
  const nav = app === 'admin' ? read(`${root}/web/src/nav.ts`) : read('packages/ui/src/components/Nav.tsx');
  const links =
    app === 'admin'
      ? [...nav.matchAll(/href:\s*'([^']+)'/g)].map((m) => m[1])
      : [...nav.matchAll(/\['(\w+)',|href="#\/(\w+)"/g)].map((m) => m[1] ?? m[2]);
  for (const link of links) {
    const found =
      app === 'admin'
        ? registry.includes(`nav: '${link}'`) && dirs.has(link.split('/').at(-1))
        : entries.some((m) => m[1] === link);
    if (!found) throw Error(`Menu sem módulo: ${link}`);
  }
}
if (!selected || selected === '--check') {
  if (!selected) for (const [id, m] of items) console.log(id.padEnd(24), m.label);
  console.log(`${items.size} módulos verificados`);
} else {
  const m = items.get(selected);
  if (!m || (option && option !== '--test'))
    throw Error('Use npm run modulo -- admin/fundadores [--test] ou npm run modulo para listar.');
  console.log(`${m.label} · tie-${m.app} · ${m.routes.join(', ')}`);
  for (const key of ['files', 'shared', 'api', 'contracts', 'tests', 'browser'])
    if (m[key].length) console.log(key, [m[key]].flat().join('\n  '));
  if (selected === 'admin/config') console.log(read(`${m.folder}/Settings.tsx`).match(/const panels = \{[^}]+\}/)?.[0]);
  if (option === '--test') {
    const filters = m.tests.map((p) => p.slice(`apps/${m.app}/`.length));
    const run = spawnSync(
      process.execPath,
      ['../../node_modules/vitest/vitest.mjs', 'run', '--passWithNoTests=false', ...filters],
      {
        cwd: `apps/${m.app}`,
        stdio: 'inherit',
      },
    );
    process.exitCode = run.status ?? 1;
  }
}
