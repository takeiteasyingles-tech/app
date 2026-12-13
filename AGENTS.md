# Work by menu

Start with `npm run modulo -- admin/fundadores` or `npm run modulo -- aluno/player` using the requested menu ID. Run `npm run modulo` if you need the list. Hoje = aluno/inicio, FLIX = aluno/extra, Mic = aluno/maggie, Cards = aluno/revisao, Você = aluno/perfil.

Open the listed entry first. Follow imports into shared files, contracts and handlers only when relevant. Prefer symbol searches within large files. Keep each menu's module.json in sync. Use `--test` after the ID for focused tests, and `node scripts/modules.mjs --check` for navigation changes.

Preview local impact with `npm run ship -- --plan`. For an authorized release use `--since=<SHA>` with a verified common production baseline as described in docs/DEPLOY.md. Without a known baseline use the full release.
