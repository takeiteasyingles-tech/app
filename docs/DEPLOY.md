# Deploying Take It Easy to Cloudflare

Production is two Workers on `*.workers.dev` that share one D1 database, one R2 bucket and Workers AI:

| Worker | Directory | Serves | Origin (example) |
|---|---|---|---|
| `tie-app` | `apps/app` | course home at `/` (the landing, for everyone) + student PWA at `/app` (static assets) + `/api/*` + `/m/*` media + the daily retention cron | `https://tie-app.<subdomain>.workers.dev` |
| `tie-admin` | `apps/admin` | admin SPA (static assets) + `/admin-api/*` + `/m/*` | `https://tie-admin.<subdomain>.workers.dev` |

Shared resources: D1 `tie-db` (binding `DB`), R2 `tie-media` (binding `MEDIA`), Workers AI (binding `AI`), and four rate-limit bindings per Worker (`RL_AUTH`, `RL_AI`, `RL_API`, `RL_UPLOAD`).

All commands run from the repo root in PowerShell unless a step says `cd`. `npx wrangler` resolves the repo's pinned wrangler.

## 0. Prerequisites

- Node 24, npm 11, `npm install` done. If npm skipped the postinstall scripts, run `npm install-scripts approve esbuild workerd`.
- A Cloudflare account on the **Workers Paid** plan. Password hashing is PBKDF2 at 100k iterations, which needs more CPU per request than the free plan allows. Rate-limit bindings and Smart Placement also expect a paid account.
- A registered `workers.dev` subdomain. Check it under Dashboard → Workers & Pages → your subdomain. This guide calls it `<subdomain>`.
- Authentication. Either run `npx wrangler login`, or set an API token that has Workers Scripts:Edit, D1:Edit, Workers R2 Storage:Edit and Workers AI:Read:
  On Windows, `npm run auth:cloudflare` opens the OAuth device login in the browser (no localhost callback) and verifies that the project uses OAuth. Wrangler can load `CLOUDFLARE_API_TOKEN` from the root `.env` file even after it is removed from the current shell. Comment out that line in `.env` and remove any shell variable before deploying; otherwise the API token takes priority over the browser login.
  ```powershell
  $env:CLOUDFLARE_API_TOKEN = '<token>'
  $env:CLOUDFLARE_ACCOUNT_ID = '<account id>'
  ```
  `npm run deploy -w @tie/app` runs `check:models` (`wrangler ai models list`) first, so it needs the same authentication.
- Checks before a deploy: `npm run ship` runs typecheck, build and the AI model check (see "Updating later").
  The test battery is optional (owner's decision, 2026-12-13); run it when you want, with
  `npm run ship -- --full`, or by hand:
  ```powershell
  npm test
  npm run e2e -- --force-seed
  npm run smoke:full
  ```

## 1. Create the D1 database

```powershell
cd apps/app
npx wrangler d1 create tie-db
cd ../..
```

Copy the printed `database_id` (a UUID) into **every** `database_id` field. There are four, all with the same value:

- `apps/app/wrangler.jsonc`: the top-level `d1_databases[0].database_id` and `env.local.d1_databases[0].database_id`
- `apps/admin/wrangler.jsonc`: the same two fields

The `env.local` block must stay identical to the top-level one; `tools/parity/test/hardening.test.ts` checks this. Local data is keyed by the database id, so once the id changes the local stores look empty. Reseed them afterwards with `npm run seed -- --local` and `npm run e2e -- --force-seed`.

## 2. Create the R2 bucket

R2 must be turned on for the account first: Dashboard → R2 Object Storage → "Enable R2" (accept the R2 plan; this needs a payment method on file). Until you do, `wrangler r2 bucket create` fails with error 10042.

```powershell
npx wrangler r2 bucket create tie-media
```

The bucket stays **private**: no public bucket URL and no custom domain. Media only goes out through the Workers' `/m/*` routes, behind the `tie_m` cookie or a session.

## 3. Turnstile widget

Dashboard → Turnstile → Add widget:

- Name: `Take It Easy`
- Hostnames: `tie-app.<subdomain>.workers.dev` and `tie-admin.<subdomain>.workers.dev` (one widget covers both Workers)
- Widget mode: **Managed**. The app renders it as "interaction-only", so it stays hidden unless Cloudflare needs a click.

Note the **site key** (public) and the **secret key**. The Workers verify the `action` too: `signup`, `login`, `reset` and `reset_request` on tie-app; `login` and `invite` on tie-admin.

## 4. Production vars in wrangler.jsonc

Fill the `vars` block in each file. As in step 1, fill **both** the top-level block and `env.local.vars` with the same values. Local dev overrides them from `.dev.vars`.

`apps/app/wrangler.jsonc`:
```jsonc
"vars": {
  "TURNSTILE_SITEKEY": "<turnstile site key>",
  "APP_ORIGIN": "https://tie-app.<subdomain>.workers.dev",
  "MAIL_FROM": "Take It Easy <no-reply@<your verified domain>>"
}
```
(`MAIL_FROM` is the sender of the password-reset e-mail; see step 5a.)

`apps/admin/wrangler.jsonc`:
```jsonc
"vars": {
  "TURNSTILE_SITEKEY": "<turnstile site key>",
  "APP_ORIGIN": "https://tie-admin.<subdomain>.workers.dev"
}
```

Rules:
- `APP_ORIGIN` is https, has no trailing slash, and is each Worker's **own** origin.
- Do **not** add `COOKIE_PREFIX`. Leaving it out keeps the `__Host-` cookie prefix.
- Never use the Turnstile test keys (`1x00…AA`) in production.

If any of these is wrong, the Workers answer every non-local request with HTTP 500 and log `misconfigured deploy` with the list of problems (`packages/worker-core/src/config.ts`).

The admin Worker builds password-reset links to the student app. It assumes `tie-admin.*` maps to `tie-app.*`. If the app lives elsewhere, either add `"STUDENT_APP_ORIGIN": "https://…"` to the admin `vars` (both blocks), or set `app.origin` later under Admin → Configurações.

## 5. Secrets

Three secrets per Worker. `MEDIA_TOKEN_KEY` and `IP_HASH_SALT` must be **the same on both Workers**, so media cookies and IP hashes line up. Generate the values once:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"   # MEDIA_TOKEN_KEY
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"   # IP_HASH_SALT
```

The Workers do not exist until their first deploy. You can either deploy first (step 8) and add the secrets right after (the Workers answer 500 until then), or let `secret put` create them. Each command prompts for the value; paste it, and never put it on the command line or in a file in the repo:

```powershell
cd apps/app
npx wrangler secret put TURNSTILE_SECRET
npx wrangler secret put MEDIA_TOKEN_KEY
npx wrangler secret put IP_HASH_SALT
cd ../admin
npx wrangler secret put TURNSTILE_SECRET
npx wrangler secret put MEDIA_TOKEN_KEY
npx wrangler secret put IP_HASH_SALT
cd ../..
```

Confirm with `npx wrangler secret list` in each app dir.

## 5a. E-mail (own SMTP server, or Resend)

**Own SMTP server (no deploy needed).** Admin → Configurações → E-mail (`settings.manage`) holds the mail
server of the school's domain: host, port (465/2465 TLS; 587/2525/2587 STARTTLS; Workers cannot open
port 25), user, password, sender. While it is on, founder invitations and password-reset e-mails of both
Workers go through it and only through it; a failed invitation shows the reason and the manual link. Off
or absent, Resend sends as described below. After saving, use "Enviar e-mail de teste". The domain needs
the provider's SPF and DKIM records. The password is sealed under `MEDIA_TOKEN_KEY`, which must be the
same on both Workers; if that key changes, type the password again. A mail host behind Cloudflare's proxy
(orange cloud) is unreachable from a Worker: set its DNS record to **DNS only**.

### Resend

Founder invitations also use Resend from `tie-admin`. Set its `RESEND_API_KEY` secret with
`cd apps/admin; npx wrangler secret put RESEND_API_KEY`, and set `MAIL_FROM` on both Workers to
an address on the verified domain. Without the admin key or on a delivery error, the panel
shows a one-time link to send manually. Apply migrations `0022_founder_waitlist.sql`,
`0023_founder_mail_status.sql` and `0024_founder_guardian.sql` before
deploying either Worker: new student accounts require a founder invitation token.

"Esqueci a senha" on the student app e-mails a one-time link (`https://tie-app…/#/entrar?reset=<token>`, valid 1 hour, at most 3 per account per hour) through [Resend](https://resend.com)'s HTTP API. Tie-admin also sends founder invitations.

1. Create a Resend account (the free tier sends 100 e-mails/day, 3000/month).
2. Resend → Domains → **Add domain**. Use a domain you control, ideally a subdomain such as `mail.<your domain>` so its reputation is separate from your main mail. Resend shows the DNS records to create at your DNS provider (in Cloudflare: Dashboard → your zone → DNS → Records):
   - **DKIM**: a `TXT` record `resend._domainkey.<domain>` with the public key Resend gives you;
   - **SPF**: an `MX` record `send.<domain>` → `feedback-smtp.<region>.amazonses.com` (priority 10) and a `TXT` record `send.<domain>` → `v=spf1 include:amazonses.com ~all`;
   - **DMARC** (recommended): a `TXT` record `_dmarc.<domain>` → `v=DMARC1; p=none;` (tighten to `quarantine` once mail flows).
   
   Copy the values exactly as Resend shows them (they vary by region), set the Cloudflare records to **DNS only** (grey cloud), and click **Verify** in Resend. Verification usually takes minutes, sometimes up to a few hours.
3. Resend → API Keys → **Create API key**, permission **Sending access**, restricted to that domain. Copy it (`re_…`; shown once).
4. Store it as a secret of tie-app (paste when prompted):
   ```powershell
   cd apps/app
   npx wrangler secret put RESEND_API_KEY
   cd ../..
   ```
5. Set `MAIL_FROM` in `apps/app/wrangler.jsonc`, in **both** the top-level `vars` and `env.local.vars` (they must match; `tools/parity/test/hardening.test.ts` checks it), to an address on the verified domain, e.g. `"Take It Easy <no-reply@mail.<your domain>>"`. The committed value, `onboarding@resend.dev`, is Resend's shared test sender: it only delivers to the e-mail address of the Resend account itself.
6. Deploy tie-app (step 8), then test: on `#/entrar` choose "Esqueci a senha", enter your own address, open the e-mail and set a new password. Resend → Emails shows each send and its delivery status.

Without `RESEND_API_KEY` the app still works: the request answers as usual, nothing is sent, and the Worker logs a warning (`mail not sent: RESEND_API_KEY is not set`, without the link). Staff can still issue a reset link from Admin → Usuários. Locally (`npm run dev:app`) leave the key unset: the reset link is printed in the wrangler console.

## 5b. Cloned assistant voices (ElevenLabs)

An assistant with a cloned voice speaks the HD voice (`/api/tts`) through ElevenLabs; every other assistant keeps the Workers AI voice. The audio is cached in R2 like any TTS and billed against the same Mic quota. Everything is set in the admin, no deploy needed:

1. ElevenLabs account on a plan with Instant Voice Clone (Starter or above). Developers → API Keys → create a key with access to Text to Speech and Voices.
2. Admin → **Configurações → Vozes** (admins, `settings.manage`): paste the key and save. It is stored sealed in `app_settings['voice.eleven.key']` (AES-GCM under a key derived from `MEDIA_TOKEN_KEY`, which is why that secret must be the same on both Workers) and never shown again, only its last 4 characters.
3. For each assistant, either paste the id of a voice that already exists in the ElevenLabs account, or click **Clonar voz…** and send a sample (1 to 3 minutes of clean speech, MP3 or WAV up to 10 MB; Margaret's is `prototipo/personagens/Margaret/voz.mp3`). **Testar** plays a short line with the stored key, model and voice.
4. Pick the model on the same screen (default `eleven_turbo_v2_5`, low latency).

If ElevenLabs fails, `/api/tts` answers `ai_unavailable` and the app falls back to the browser voice, as for any TTS failure. The old env route still works as a fallback when nothing is set in the admin: the `ELEVENLABS_API_KEY` secret and the `ELEVENLABS_VOICES` / `ELEVENLABS_MODEL` vars of tie-app.

### ElevenLabs agents in the Mic (spec 05 "Mic avatar per assistant")

An assistant can hand its Mic conversations to an ElevenLabs agent (Admin → Assistentes → the assistant → Imagens e vídeos → **Avatar no Mic → Agente ElevenLabs**: the agent id and the modes). Requirements:

1. The key saved in Configurações → Vozes must belong to the ElevenLabs workspace that owns the agent and be allowed to use **Agents** (tie-app asks it for signed URLs and reads each conversation's length to bill it). **Verificar agente** in the assistant editor checks exactly that.
2. In ElevenLabs → the agent → **Security**, turn on **Enable authentication**: only signed URLs (what tie-app uses) can then start a conversation, and nobody can spend the account's credits with the bare agent id.
3. The agent's audio formats stay PCM (the default `pcm_16000`); μ-law is not supported by the app.

Each conversation reserves up to 10 minutes of the learner's monthly quota when it starts and is settled with the length ElevenLabs measured, on `/end` or by the daily cron. Nothing to deploy when switching an assistant between the embed, the agent and its own avatar.

## 6. Migrations (remote)

```powershell
cd apps/app
npx wrangler d1 migrations apply tie-db --remote
cd ../..
```

This applies every file in `packages/db/migrations` (`0001…0020`). The admin config points at the same directory, so there is only one migration history. The seed in step 7 also runs this, but applying migrations on their own first shows any SQL error right away.

## 7. Seed content and media (remote)

```powershell
npm run seed -- --remote
```

The seed reads the content from `prototipo/` (read-only) and then:
1. writes the content and config rows: episodes, Mic phrases, exercises, episode materials, extras, albums, assistants, missions, option lists, gamification rules, the plans Grátis (60 min, default) and Premium (600 min), AI prompts and feature flags;
2. uploads every media file to R2 as `media/{sha8}/…`, skipping objects it already uploaded (tracked in `.seed-uploaded.json`);
3. publishes the first release (`content/{ver}/*` in R2, plus `app_settings['content.current']`).

Re-running `--remote` is safe. It only inserts missing rows, and it skips the publish once a release exists, so admin edits are never overwritten. `--remote --force` overwrites the content rows from the prototype and republishes. Only use it on purpose.

Check the result:
```powershell
cd apps/app
npx wrangler d1 execute tie-db --remote --command "SELECT key, value FROM app_settings WHERE key = 'content.current'"
cd ../..
```

## 8. Build and deploy both Workers

`wrangler deploy` uploads `dist/web` as it is; it does not build. Build first. Both SPAs read the Turnstile site key at runtime from their Worker's `TURNSTILE_SITEKEY` var: the student app from `/api/auth/config`, the admin from `/admin-api/auth/config`. No build-time variable is needed.

```powershell
npm run build -w @tie/app
npm run build -w @tie/admin

npm run deploy -w @tie/app     # check:models (Workers AI catalog), then wrangler deploy
npm run deploy -w @tie/admin
```

If `check:models` reports a model id that is missing from the account catalog, do not deploy. Choose a replacement and update `DEFAULT_MODELS` in `packages/shared/src/constants.ts`, or the `ai.model.*` keys under Admin → Configurações after the deploy.

`wrangler deploy` prints each URL. It also registers the tie-app cron (`17 6 * * *`, the retention job).

## 9. Bootstrap the super_admin

```powershell
npm run seed:bootstrap-admin -- --remote --origin https://tie-admin.<subdomain>.workers.dev
```

This creates `diego.perez@digitalsolvers.com` with the `super_admin` role and no password, then prints a one-time invite URL (`…/#/convite/<token>`, valid for 7 days). The URL is shown **only once**; only its SHA-256 is stored. Open it, set a password of at least 10 characters, and you are signed in. Running the command again revokes the unused invite and prints a new one.

Invite the rest of the team from the admin panel (Usuários → Gerar convite).

## 10. Production smoke

1. `https://tie-app.<subdomain>.workers.dev/api/health` returns `{"ai":true,"model":"…"}`. `ai:false` means the AI binding is missing, and the app falls back to demo mode.
2. Check the response headers of the app shell: a CSP, HSTS, `X-Content-Type-Options: nosniff`, and `Set-Cookie` with `__Host-` after you log in.
2a. The course home (spec 05 "Course home at /"): `/` shows the landing page ("Inglês para quem fala português", `Cache-Control: no-cache`), in a clean browser profile, signed in, and on a second visit (with the service worker); `/#/entrar` lands on `/app#/entrar` (the login, or `#/inicio` signed in); the landing's sign-up form opens `/app#/cadastro/1` with its fields filled in.
3. On a phone or in a clean browser profile, create an account (Turnstile passes invisibly), finish the onboarding, open episode 1 and play the intro, open Revisão, open an EXTRA, and run a short Mic conversation. You should see real AI replies, not the "demo" badge. Then open the report.
4. Upload a profile photo under Você.
5. In the admin panel, log in and open the Painel; the numbers should load. Edit a harmless field (for example an episode synopsis), then publish it under Publicações. Reload the app: the change shows up, and `/api/content/manifest` has the new version. Revert the change and publish again, or use Publicações → rollback.
6. Under Moderação, the photo from step 4 is pending. Remove it. The student's photo disappears, and its `/m/users/…` URL answers 404.
7. Check the logs with `npx wrangler tail tie-app` and `npx wrangler tail tie-admin`. There should be no `misconfigured deploy` lines and no unhandled errors.

## 11. Connecting Claude (MCP)

tie-admin serves an MCP endpoint at `https://tie-admin.<subdomain>.workers.dev/admin-api/mcp`. Through it, an agent (Claude Code, Claude Desktop or Codex) can create, edit and delete the course content and, with the "Publicar" permission on its token, publish it. The endpoint needs no extra configuration: it uses the D1 and R2 bindings, `RL_API` and migrations 0007 (`api_tokens`) and 0010 (`backups`, for `create_backup`).

1. Sign in to the admin as an admin, open **Configurações → Integrações** and create a token. Choose a name, the permissions and a validity (90 days by default). Copy the `tie_pat_…` value; it is shown only once.
2. Connect Claude Code:
   ```powershell
   claude mcp add --transport http take-it-easy https://tie-admin.<subdomain>.workers.dev/admin-api/mcp --header "Authorization: Bearer <token>"
   ```
   For Claude Desktop (`mcp-remote`) and Codex (`~/.codex/config.toml`), use the snippets on the same screen.
3. Smoke test: in Claude Code, `/mcp` lists `take-it-easy` with 30 tools. Ask it to "list the seasons". Its edits appear in Auditoria with the role `agent`.

The tool list, the safety rules and the troubleshooting steps are in `docs/MCP.md`. To cut an agent's access, revoke its token on the same screen.

## 12. Backups

Admin → **Operação → Backup** (admins, permission `backups.manage`). It needs migration `0010_backups.sql` and the tie-admin cron in `apps/admin/wrangler.jsonc` (`5 * * * *`, deployed with the Worker).

- **Make one now**: "Completo" dumps every table except sessions, one-time tokens and idempotency keys; "Só o conteúdo" dumps the course tables only. The file is gzip JSON in the private R2 bucket under `backups/`, and only leaves through the download button.
- **Automatic**: the cron runs every hour and makes a backup when the hour (São Paulo time) and, for weekly, the weekday match the schedule. It keeps the newest N automatic backups and deletes the older ones. Manual, agent and pre-restore backups are never pruned. The default is daily at 03:00, complete, keeping 14.
- **Restore** puts back the course content of a backup (either kind) into the draft. It upserts the backup's rows; with "Remover o que foi criado depois do backup" it also deletes newer content rows that nothing points at. Learner accounts, progress, answers, ratings and points never change, and rows they point at stay. A content backup of the current state ("Antes de restaurar") is taken first, so a restore can be undone. Learners see the result only after a publish in Publicações.
- **Disaster recovery of user data**: the panel does not restore users. To bring the whole database back to a point in time, use D1 Time Travel (`cd apps/app; npx wrangler d1 time-travel info tie-db`, then `npx wrangler d1 time-travel restore tie-db --timestamp=<unix>`). It covers the last 30 days. A complete backup file holds every row as `{tables: {name: {columns, rows}}}`, which you can use to recover specific records by hand.

## Updating later

### Scoped release

Use `npm run modulo` to list menu IDs and `npm run modulo -- admin/fundadores --test` to inspect and run the related Vitest subset. Browser paths are references. The module index is checked during ship.

Run `npm run ship -- --plan` for local changes against HEAD, including untracked files. For a release, identify the last Git commit known to be live across **both** Workers. Use the Git SHA, never a Cloudflare version ID or an assumed previous commit. If in doubt, use the full release below.

1. Preview with `npm run ship -- --plan --since=<SHA>`. Replace the placeholder with the common baseline. Preview includes pending edits and makes no network calls.
2. After commit and push, run `npm run ship -- --since=<SHA>`. This compares the entire range through HEAD. Each Web tree and Worker routes directory targets its own Worker. Shared services (including mail), packages, migrations and unclassified files select both. Documentation alone selects neither.
3. Keep the printed revision as the next baseline only after every selected deploy succeeds. After a partial failure, keep the previous baseline.

The quick checks (typecheck, module map, build, AI models) run for every release; the test battery only with `--full`. Only production builds and uploads are scoped. The release unit is a Worker, not an individual screen.

- **Fast path (code only): `npm run ship`.** One command, about 2 minutes: typecheck, module map, build and `check:models` run at the same time, then tie-app and tie-admin deploy at the same time, only if every check passed. `--full` adds the test battery (unit tests, e2e on slot 7 with `--force-seed`, `smoke:full` on slot 8; about 35 minutes). It first checks that you are on a clean `main` in sync with origin, that no branch holds unmerged work (`--ack-unmerged` to go on knowingly) and that no remote migration is pending (apply those by hand first, see below). `npm run ship -- --gates-only` runs the checks and deploys nothing. Logs: `tools/e2e/out/ship/<step>.log`. It does not apply migrations, publish content or seed.
- Code only, by hand: `npm run typecheck; npm test; npm run build`, then `npm run deploy -w @tie/app` and `npm run deploy -w @tie/admin`.
- New migration in `packages/db/migrations/`: `cd apps/app; npx wrangler d1 migrations apply tie-db --remote` **before** you deploy code that depends on it.
  - `0010_backups` (the Backup screen and its cron): apply it before deploying tie-admin, or the Backup screen and the cron answer errors.
  - `0006_step_order` (the order of steps 1-3) changes the `steps` content rows: right after applying it and deploying both Workers, publish once from Admin → Publicações so `catalog.json` carries the new order. Until then the app shows the old step names on the new step bodies.
  - `0025_episode_materials_rename` renames content and learner tables (`episode_materials`, `episode_test_*`, `materials_num`) and drops `user_ebooks` and the empty book columns. Workers deployed before it do not know the new names, and the new Workers do not know the old ones, so do it in one go, at a quiet hour: full backup (Admin → Backup), build both Workers, apply the migration, deploy both at once, then save any episode in the admin (which publishes) or publish from Publicações. Learner answers and results keep their rows. `wrangler rollback` to an older Worker does not work after it.
  - `0026_scene_captions` only adds two columns: apply it before deploying, then deploy both Workers. To generate captions, create a Gemini API key at aistudio.google.com and save it in Admin → Configurações → Valores do app → Provedores de IA (Google).
- Content is edited and published from the admin panel. Do not re-seed production to change content.
- Rollback: Admin → Publicações → rollback to a previous content release. For code, use `npx wrangler rollback` in the app's directory.
