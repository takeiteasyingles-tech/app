import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const projectRoot = fileURLToPath(new URL('../', import.meta.url));

if (!existsSync(wrangler)) {
  console.error('Wrangler não está instalado. Execute npm install antes de autenticar.');
  process.exit(1);
}

// A sessão OAuth é global. Executar fora do repositório evita carregar um .env
// local, e remover as credenciais do subprocesso impede que um token antigo
// tenha prioridade sobre o login pelo navegador.
const env = { ...process.env };
for (const name of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_API_KEY', 'CLOUDFLARE_EMAIL', 'CF_API_TOKEN']) {
  delete env[name];
}

function run(args, cwd = tmpdir()) {
  const result = spawnSync(process.execPath, [wrangler, ...args], {
    cwd,
    env,
    stdio: 'inherit',
  });
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

console.log('Abrindo a autenticação da Cloudflare no navegador (sem callback localhost)...');
run(['login', '--device', '--browser']);

// Conferir na pasta do projeto é essencial: Wrangler pode recarregar um token
// de .env mesmo que ele tenha sido removido das variáveis do PowerShell.
const active = spawnSync(process.execPath, [wrangler, 'auth', 'token', '--json'], {
  cwd: projectRoot,
  env,
  encoding: 'utf8',
});
let authType;
try {
  authType = JSON.parse(active.stdout).type;
} catch {
  // A saída pode incluir mensagens de erro; nunca imprimir o token bruto.
}
if (active.status !== 0 || authType !== 'oauth') {
  console.error(
    'O projeto ainda está usando um API token. Desative CLOUDFLARE_API_TOKEN no .env ou no ambiente e execute este comando novamente.',
  );
  process.exit(1);
}

console.log('\nVerificando as contas acessíveis:');
run(['whoami'], projectRoot);
console.log('\nConfira se a conta b8dcb559961c08f99e89db62e8b4c747 aparece acima.');
