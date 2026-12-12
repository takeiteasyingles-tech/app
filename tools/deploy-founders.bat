@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0.." || goto :fail

echo.
echo === Take It Easy - deploy da area de fundadores ===
echo Pasta: %CD%
echo.

where git >nul 2>&1 || (echo ERRO: git nao encontrado no PATH. & goto :fail)
where npm >nul 2>&1 || (echo ERRO: npm nao encontrado no PATH. & goto :fail)

for /f "delims=" %%B in ('git branch --show-current') do set "CURRENT_BRANCH=%%B"
if not "%CURRENT_BRANCH%"=="main" (
  echo ERRO: faca o deploy a partir da branch main. Branch atual: %CURRENT_BRANCH%
  goto :fail
)

git diff --cached --quiet
if errorlevel 1 (
  echo ERRO: o indice ja contem arquivos staged. Revise com git diff --cached antes de executar.
  goto :fail
)

echo [1/9] Atualizando referencia do remoto...
git fetch origin main || goto :fail
git merge-base --is-ancestor origin/main HEAD
if errorlevel 1 (
  echo ERRO: a main local esta atras da origin/main. Atualize e resolva isso antes do deploy.
  goto :fail
)

set "UNMERGED_BRANCH=0"
for /f "delims=" %%B in ('git branch -a --no-merged main') do (
  echo Branch nao integrada: %%B
  set "UNMERGED_BRANCH=1"
)
if "%UNMERGED_BRANCH%"=="1" (
  echo ATENCAO: a branch de recuperacao antiga precisa ser revisada.
  echo Nao mescle nem apague branches automaticamente. Autoriza seguir sem integrar as branches acima?
  choice /C SN /M "S=seguir, N=interromper"
  if errorlevel 2 goto :fail
)

echo [2/9] Verificando tipos, testes e builds...
call npm run typecheck || goto :fail
call npm test || goto :fail
call npm run build || goto :fail
call npm run e2e -- --force-seed || goto :fail
call npm run smoke:full || goto :fail

echo [3/9] Verificando autenticacao Cloudflare...
call npx wrangler whoami || (
  echo ERRO: autentique no PowerShell com npx wrangler login e execute este arquivo de novo.
  goto :fail
)

echo [4/9] Preparando somente os arquivos desta entrega...
git add -- ^
  apps/admin/.dev.vars.example ^
  apps/admin/web/src/nav.ts ^
  apps/admin/web/src/router.ts ^
  apps/admin/web/src/screens/registry.ts ^
  apps/admin/web/src/screens/Founders.tsx ^
  apps/admin/worker/src/routes/index.ts ^
  apps/admin/worker/src/routes/publish.ts ^
  apps/admin/worker/src/routes/founders.ts ^
  apps/admin/worker/test/helpers.ts ^
  apps/admin/worker/test/founders.test.ts ^
  apps/admin/wrangler.jsonc ^
  apps/app/web/home.html ^
  apps/app/web/src/screens/cadastro/Cadastro.tsx ^
  apps/app/web/src/site/config.ts ^
  apps/app/web/src/site/main.ts ^
  apps/app/web/src/site/site.css ^
  apps/app/worker/src/account/test/auth.test.ts ^
  apps/app/worker/src/account/test/helpers.ts ^
  apps/app/worker/src/account/test/hardening.test.ts ^
  apps/app/worker/src/index.ts ^
  apps/app/worker/src/routes/auth.ts ^
  apps/app/worker/src/routes/founders.ts ^
  apps/app/worker/test/integration/app.test.ts ^
  docs/DEPLOY.md ^
  docs/spec/05-foundation-notes.md ^
  packages/db/migrations/0022_founder_waitlist.sql ^
  packages/db/migrations/0023_founder_mail_status.sql ^
  packages/shared/src/contracts/auth.ts ^
  packages/shared/src/contracts/admin.ts ^
  packages/shared/src/contracts/index.ts ^
  packages/shared/src/contracts/founders.ts ^
  packages/shared/test/contracts.test.ts ^
  tools/deploy-founders.bat || goto :fail

git diff --quiet
if errorlevel 1 (
  echo ERRO: ha outras alteracoes fora desta entrega. Revise git status antes do deploy.
  goto :fail
)
for /f "delims=" %%F in ('git ls-files --others --exclude-standard') do (
  echo Arquivo nao rastreado: %%F
  set "UNTRACKED_FILE=1"
)
if "%UNTRACKED_FILE%"=="1" (
  echo ERRO: ha arquivos nao rastreados fora desta entrega. Revise git status.
  goto :fail
)
git diff --cached --check || goto :fail

git diff --cached --quiet
if not errorlevel 1 goto :skip_commit
git commit -m "Add founder waitlist and manual invitations" || goto :fail
:skip_commit

echo [5/9] Enviando main para origin...
git push origin main || goto :fail

echo [6/9] Aplicando migracoes remotas no D1...
pushd apps\app || goto :fail
call npx wrangler d1 migrations apply tie-db --remote
if errorlevel 1 (popd & goto :fail)
popd

echo [7/9] Publicando tie-app...
call npm run deploy -w @tie/app || goto :fail

echo [8/9] Publicando tie-admin...
call npm run deploy -w @tie/admin || goto :fail

echo [9/9] Verificando os dominios...
curl.exe -fsS --max-time 30 -o NUL https://takeiteasyingles.com.br/ || goto :fail
curl.exe -fsS --max-time 30 -o NUL https://admin.takeiteasyingles.com.br/ || goto :fail

echo.
echo DEPLOY CONCLUIDO. Confira o formulario de fundadores e o painel admin no navegador.
pause
exit /b 0

:fail
echo.
echo DEPLOY INTERROMPIDO. Leia o erro acima.
echo Etapas anteriores podem ter sido concluidas; verifique Git, D1 e Workers antes de repetir.
pause
exit /b 1
