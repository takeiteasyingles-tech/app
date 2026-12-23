// Course home (web/home.html): the page's phase (pre-premiere, MVP, official launch), the premiere
// countdown, the demo conversation with the Woods and the Alunos Fundadores waitlist form, which posts
// to /api/founders. Staff invite each founder from the admin; the invitation opens the app's sign-up.
// The CSP forbids innerHTML: every node is built with the DOM API.
import type { FounderApplyStatus } from '@tie/shared/contracts/founders';
import { youtubeEmbedUrl } from '@tie/shared/domain/youtube';
import '@tie/ui/css/fonts.css';
import './site.css';
import { isLegalDoc, LEGAL_DOCS, type LegalDoc } from '../legalDocs';
import { type Fase, SITE } from './config';
import { CONVERSAS, type Opcao, type Personagem, RESULTADOS, type Tipo } from './conversa';

/* ---------- Phase ---------- */

function faseAtual(): Fase {
  const q = new URLSearchParams(location.search).get('fase');
  if (q === 'pre' || q === 'mvp' || q === 'oficial') return q;
  if (SITE.forcarFase) return SITE.forcarFase;
  const agora = Date.now();
  if (agora >= new Date(SITE.lancamentoOficial).getTime()) return 'oficial';
  if (agora >= new Date(SITE.estreia).getTime()) return 'mvp';
  return 'pre';
}
const FASE = faseAtual();
document.body.classList.add(`fase-${FASE}`);
const CTA_EPISODIO = FASE === 'pre' ? 'Quero ser Aluno Fundador' : 'Assistir ao Episódio 1 grátis';

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

/** document.createElement with classes and children (strings become text nodes). */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...children);
  return e;
}

/* ---------- Countdown ---------- */

const cdBox = document.querySelector<HTMLElement>('.countdown');
// Forced 'pre' after the premiere date: nothing left to count down to.
if (cdBox && FASE === 'pre' && new Date(SITE.estreia).getTime() <= Date.now()) cdBox.hidden = true;
if (FASE === 'pre' && cdBox && !cdBox.hidden) {
  const alvo = new Date(SITE.estreia).getTime();
  const cell = (k: string) => document.querySelector<HTMLElement>(`[data-cd="${k}"]`);
  const [d, h, m] = [cell('d'), cell('h'), cell('m')];
  const tick = () => {
    const s = Math.max(0, Math.floor((alvo - Date.now()) / 1000));
    if (d) d.textContent = String(Math.floor(s / 86400));
    if (h) h.textContent = String(Math.floor((s % 86400) / 3600)).padStart(2, '0');
    if (m) m.textContent = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  };
  tick();
  setInterval(tick, 30000);
}

/* ---------- YouTube video: the cover becomes the player on click ---------- */

for (const capa of document.querySelectorAll<HTMLAnchorElement>('a[data-youtube]')) {
  capa.addEventListener('click', (e) => {
    // Ctrl/Shift/middle click keep opening the video on YouTube.
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const frame = document.createElement('iframe');
    frame.title = 'Episódio 4: A Walk on Main Street';
    frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.src = `${youtubeEmbedUrl(capa.dataset.youtube ?? '', location.origin)}&autoplay=1`;
    capa.replaceWith(frame);
    frame.focus();
  });
}

/* ---------- Termos de Uso and Política de Privacidade, in a window over the page ---------- */

/** The native modal dialog keeps focus inside, closes on Escape and gives focus back to the link. */
function abrirDocumento(doc: LegalDoc) {
  const d = LEGAL_DOCS[doc];
  const fechar = el('button', 'doc-fechar', '×');
  fechar.type = 'button';
  fechar.setAttribute('aria-label', 'Fechar');
  const titulo = el('h2', '', d.title);
  titulo.id = 'doc-titulo';
  const versao = el('p', 'small muted');
  versao.hidden = true;
  const texto = el('div', 'doc-texto', el('p', '', d.intro));
  for (const { h, t } of d.items) texto.append(el('h3', '', h), el('p', '', t));
  texto.append(versao);
  const janela = el('dialog', 'doc', el('div', 'doc-topo', titulo, fechar), texto);
  janela.setAttribute('aria-labelledby', titulo.id);
  fechar.addEventListener('click', () => janela.close());
  // The content covers the whole box, so a click on the dialog itself is a click on the backdrop.
  janela.addEventListener('click', (e) => {
    if (e.target === janela) janela.close();
  });
  janela.addEventListener('close', () => janela.remove());
  document.body.append(janela);
  janela.showModal();
  siteConfig().then(
    (c) => {
      versao.textContent = `Versão ${c.termsVersion}`;
      versao.hidden = !c.termsVersion;
    },
    () => {},
  );
}

for (const link of document.querySelectorAll<HTMLAnchorElement>('a[data-doc]')) {
  link.addEventListener('click', (e) => {
    const doc = link.dataset.doc;
    // Ctrl/Shift/middle click keep opening the document in the app, in another tab.
    if (e.ctrlKey || e.metaKey || e.shiftKey || !isLegalDoc(doc)) return;
    e.preventDefault();
    abrirDocumento(doc);
  });
}

/* ---------- Talk to the Woods ---------- */

const ROTULO: Record<Tipo, string> = { certo: 'Certo', ajuste: 'Ajuste', natural: 'Mais natural' };
const PONTOS: Record<Tipo, number> = { certo: 2, natural: 1, ajuste: 0 };
const MAX_PONTOS = 14;

const pick = byId('woods-pick');
const chat = byId('chat');
const body = byId('chat-body');
const opcoesEl = byId('chat-opcoes');
const resEl = byId('chat-resultado');
const barra = byId('chat-progresso');

if (pick && chat && body && opcoesEl && resEl && barra) {
  let estado: { id: Personagem; i: number; pontos: number } | null = null;

  const rolar = () => {
    body.scrollTop = body.scrollHeight;
  };
  const add = (cls: string, ...children: (Node | string)[]) => {
    body.append(el('div', `msg ${cls}`, ...children));
    rolar();
  };
  const botFala = (en: string, pt: string) => {
    const e = el('span', 'en', en);
    e.lang = 'en';
    add('bot', e, el('span', 'pt', pt));
  };

  const iniciar = (id: Personagem) => {
    const c = CONVERSAS[id];
    estado = { id, i: 0, pontos: 0 };
    const foto = byId<HTMLImageElement>('chat-foto');
    if (foto) foto.src = c.foto;
    const nome = byId('chat-nome');
    if (nome) nome.textContent = c.nome;
    const onde = byId('chat-onde');
    if (onde) onde.textContent = c.onde;
    body.replaceChildren();
    resEl.hidden = true;
    resEl.replaceChildren();
    pick.hidden = true;
    chat.classList.add('open');
    chat.scrollIntoView({ behavior: 'smooth', block: 'start' });
    proxima();
  };

  const proxima = () => {
    if (!estado) return;
    const c = CONVERSAS[estado.id];
    const f = c.falas[estado.i];
    if (!f) return;
    barra.style.width = `${(estado.i / c.falas.length) * 100}%`;
    opcoesEl.replaceChildren();
    opcoesEl.hidden = true;
    const t = el('div', 'typing', el('i'), el('i'), el('i'));
    body.append(t);
    rolar();
    setTimeout(() => {
      t.remove();
      botFala(f.en, f.pt);
      opcoesEl.hidden = false;
      opcoesEl.append(el('p', '', 'Sua resposta'));
      for (const o of f.opcoes) {
        const b = el('button', 'opcao', o.t);
        b.type = 'button';
        b.lang = 'en';
        b.addEventListener('click', () => responder(o));
        opcoesEl.append(b);
      }
    }, 650);
  };

  const responder = (o: Opcao) => {
    if (!estado) return;
    opcoesEl.replaceChildren();
    opcoesEl.hidden = true;
    add('user', o.t);
    add(`fb ${o.tipo}`, el('b', '', ROTULO[o.tipo]), o.fb);
    estado.pontos += PONTOS[o.tipo];
    estado.i++;
    setTimeout(estado.i < CONVERSAS[estado.id].falas.length ? proxima : final, 700);
  };

  const final = () => {
    if (!estado) return;
    const atual = estado;
    const c = CONVERSAS[atual.id];
    barra.style.width = '100%';
    const r = RESULTADOS.find((x) => atual.pontos <= x.ate) ?? RESULTADOS[RESULTADOS.length - 1];
    if (!r) return;
    botFala('Thanks for the chat! See you on Main Street.', 'Obrigado pela conversa! Te vejo na Main Street.');
    const outro: Personagem = atual.id === 'margaret' ? 'robert' : 'margaret';
    const cta = el('a', 'btn btn-cta', CTA_EPISODIO);
    cta.href = '#cadastro';
    const trocar = el('button', 'btn btn-ghost', `Conversar com ${outro === 'robert' ? 'o Robert' : 'a Maggie'}`);
    trocar.type = 'button';
    trocar.addEventListener('click', () => iniciar(outro));
    resEl.replaceChildren(
      el('p', 'eyebrow', 'Seu ponto de partida estimado'),
      el('div', 'nivel', r.nivel),
      el('h3', 'mt8', r.titulo),
      el('p', '', r.texto),
      el(
        'p',
        'small muted',
        `Você fez ${atual.pontos} de ${MAX_PONTOS} pontos com ${c.apelido}. ` +
          'Estimativa com base em 7 respostas prontas, não é teste de proficiência.',
      ),
      el('div', 'acoes', cta, trocar),
    );
    resEl.hidden = false;
  };

  for (const b of pick.querySelectorAll<HTMLElement>('[data-personagem]')) {
    const id = b.dataset.personagem;
    if (id === 'margaret' || id === 'robert') b.addEventListener('click', () => iniciar(id));
  }
  byId('chat-trocar')?.addEventListener('click', () => {
    chat.classList.remove('open');
    pick.hidden = false;
  });
  byId<HTMLInputElement>('legenda')?.addEventListener('change', (e) => {
    chat.classList.toggle('sem-legenda', !(e.currentTarget as HTMLInputElement).checked);
  });
}

/* ---------- Alunos Fundadores: the waitlist form (POST /api/founders) ---------- */

/** Age from dd/mm/aaaa, or null when it is not a real past date. */
function idade(str: string, hoje = new Date()): number | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(str);
  if (!m) return null;
  const d = Number(m[1]);
  const mes = Number(m[2]);
  const a = Number(m[3]);
  const dt = new Date(a, mes - 1, d);
  if (dt.getDate() !== d || dt.getMonth() !== mes - 1 || a < 1900 || dt > hoje) return null;
  let anos = hoje.getFullYear() - a;
  if (hoje.getMonth() < mes - 1 || (hoje.getMonth() === mes - 1 && hoje.getDate() < d)) anos--;
  return anos;
}

/** dd/mm/aaaa → YYYY-MM-DD. */
const isoDe = (br: string) => br.split('/').reverse().join('-');

const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
const nomeCompleto = (v: string) => v.trim().split(/\s+/).length >= 2;

const form = byId<HTMLFormElement>('form-cadastro');
const nasc = byId<HTMLInputElement>('f-nasc');
const blocoResp = byId('bloco-responsavel');
const erroEl = byId('form-erro');

const menorDeIdade = (v: string) => {
  const anos = idade(v);
  return anos !== null && anos < 18;
};

nasc?.addEventListener('input', () => {
  let v = nasc.value.replace(/\D/g, '').slice(0, 8);
  if (v.length > 4) v = `${v.slice(0, 2)}/${v.slice(2, 4)}/${v.slice(4)}`;
  else if (v.length > 2) v = `${v.slice(0, 2)}/${v.slice(2)}`;
  nasc.value = v;
  blocoResp?.classList.toggle('show', menorDeIdade(v));
});

function marcar(input: HTMLInputElement, ok: boolean): boolean {
  input.closest('.campo')?.classList.toggle('invalido', !ok);
  input.setAttribute('aria-invalid', String(!ok));
  return ok;
}

function mostrarErro(msg: string) {
  if (!erroEl) return;
  erroEl.textContent = msg;
  erroEl.hidden = !msg;
}

/* Turnstile: loads on the first interaction with the form; "interaction-only", so it takes no space
   unless Cloudflare needs a click. The CSP allows challenges.cloudflare.com (script-src, frame-src). */

interface TurnstileApi {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  reset(id: string): void;
}
type TurnstileWindow = Window & { turnstile?: TurnstileApi };

const TEST_SITEKEY = '1x00000000000000000000AA';
const DUMMY_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';
const ERRO_VERIFICACAO = 'Não deu para fazer a verificação de segurança. Confira a internet e tente de novo.';
const ts = {
  started: false,
  widget: '',
  api: null as TurnstileApi | null,
  token: '',
  interactive: false,
  waiters: [] as ((t: string | null) => void)[],
};
let configP: Promise<{ termsVersion: string; turnstileSiteKey: string }> | null = null;

function siteConfig() {
  configP ??= fetch('/api/auth/config', { headers: { Accept: 'application/json' } })
    .then((res) => {
      if (!res.ok) throw new Error('config');
      return res.json() as Promise<{ termsVersion: string; turnstileSiteKey: string }>;
    })
    .catch((err: unknown) => {
      configP = null;
      throw err;
    });
  return configP;
}

function settle(t: string | null) {
  for (const fn of ts.waiters.splice(0)) fn(t);
}

function loadTurnstile(): Promise<TurnstileApi> {
  const w = window as TurnstileWindow;
  if (w.turnstile) return Promise.resolve(w.turnstile);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => (w.turnstile ? resolve(w.turnstile) : reject(new Error('turnstile')));
    s.onerror = () => {
      s.remove();
      reject(new Error('turnstile'));
    };
    document.head.append(s);
  });
}

function startTurnstile() {
  if (ts.started) return;
  ts.started = true;
  void siteConfig()
    .then(async (cfg) => {
      const key = cfg.turnstileSiteKey;
      // Local dev uses Cloudflare's always-pass test key; the server accepts its dummy token.
      if (!key || key === TEST_SITEKEY) {
        ts.token = DUMMY_TOKEN;
        settle(DUMMY_TOKEN);
        return;
      }
      const api = await loadTurnstile();
      const holder = byId('cf-turnstile');
      if (!holder) throw new Error('turnstile holder');
      ts.api = api;
      ts.widget = api.render(holder, {
        sitekey: key,
        action: 'signup',
        appearance: 'interaction-only',
        language: 'pt-br',
        'refresh-expired': 'auto',
        callback: (t: string) => {
          ts.token = t;
          ts.interactive = false;
          settle(t);
        },
        'expired-callback': () => {
          ts.token = '';
        },
        'before-interactive-callback': () => {
          ts.interactive = true;
        },
        'after-interactive-callback': () => {
          ts.interactive = false;
        },
        'error-callback': () => {
          ts.token = '';
          settle(null);
          return true;
        },
      });
    })
    .catch(() => {
      ts.started = false;
      settle(null);
    });
}

/** A fresh token: waits up to 20 s, or up to 3 min while Cloudflare shows its checkbox. */
function turnstileToken(): Promise<string> {
  if (ts.token) return Promise.resolve(ts.token);
  startTurnstile();
  return new Promise((resolve, reject) => {
    const inicio = Date.now();
    const done = (t: string | null) => {
      clearInterval(timer);
      if (t) resolve(t);
      else reject(new Error(ERRO_VERIFICACAO));
    };
    const timer = setInterval(() => {
      const limite = ts.interactive ? 180_000 : 20_000;
      if (Date.now() - inicio < limite) {
        if (ts.interactive) mostrarErro('Marque a caixa “Confirme que é humano” logo acima do botão.');
        return;
      }
      ts.waiters = ts.waiters.filter((w) => w !== done);
      done(null);
    }, 1000);
    ts.waiters.push(done);
  });
}

function resetTurnstile() {
  if (ts.token === DUMMY_TOKEN) return;
  ts.token = '';
  if (ts.api && ts.widget) {
    try {
      ts.api.reset(ts.widget);
    } catch {
      // The next submit renders again.
    }
  }
}

form?.addEventListener('focusin', startTurnstile, { once: true });

const btnEnviar = form?.querySelector<HTMLButtonElement>('button[type="submit"]') ?? null;

/** Swaps the form for the outcome. With `existente` nothing was registered: it offers a way on. */
function mostrarResultado(titulo: string, texto: string, existente?: FounderApplyStatus) {
  const sTitulo = byId('s-titulo');
  const sTexto = byId('s-texto');
  const sAcoes = byId('s-acoes');
  const sEntrar = byId('s-entrar');
  if (sTitulo) sTitulo.textContent = titulo;
  if (sTexto) sTexto.textContent = texto;
  if (sAcoes) sAcoes.hidden = !existente;
  if (sEntrar) sEntrar.hidden = existente !== 'has_account';
  if (form) form.hidden = true;
  byId('sucesso')?.classList.add('show');
}

byId('s-outro')?.addEventListener('click', () => {
  byId('sucesso')?.classList.remove('show');
  if (!form) return;
  form.hidden = false;
  const email = form.elements.namedItem('email') as HTMLInputElement;
  email.value = '';
  email.focus();
});

form?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (btnEnviar?.disabled) return;
  mostrarErro('');
  const campo = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const nome = campo('nome');
  const apelido = campo('apelido');
  const nascimento = campo('nascimento');
  const email = campo('email');
  const aceite = campo('aceite');

  let ok = true;
  ok = marcar(nome, nomeCompleto(nome.value)) && ok;
  ok = marcar(apelido, apelido.value.trim().length >= 2) && ok;
  // The server accepts ages 5 to 110 (account/common.ts checkBirth).
  const anos = idade(nascimento.value);
  ok = marcar(nascimento, anos !== null && anos >= 5 && anos <= 110) && ok;
  ok = marcar(email, emailOk(email.value.trim())) && ok;
  const menor = anos !== null && anos < 18;
  if (menor) {
    const respNome = campo('responsavel_nome');
    const respEmail = campo('responsavel_email');
    const respOk = campo('responsavel_autoriza');
    ok = marcar(respNome, nomeCompleto(respNome.value)) && ok;
    const re = respEmail.value.trim().toLowerCase();
    ok = marcar(respEmail, emailOk(re) && re !== email.value.trim().toLowerCase()) && ok;
    byId('check-resp')?.classList.toggle('invalido', !respOk.checked);
    ok = respOk.checked && ok;
  }
  byId('check-termos')?.classList.toggle('invalido', !aceite.checked);
  ok = aceite.checked && ok;
  if (!ok) {
    form.querySelector<HTMLInputElement>('.invalido input')?.focus();
    return;
  }

  if (btnEnviar) btnEnviar.disabled = true;
  try {
    const [cfg, token] = await Promise.all([siteConfig(), turnstileToken()]);
    mostrarErro('');
    const res = await fetch('/api/founders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        fullName: nome.value.trim().replace(/\s+/g, ' '),
        name: apelido.value.trim(),
        birth: isoDe(nascimento.value),
        email: email.value.trim(),
        termsVersion: cfg.termsVersion,
        acceptTerms: true,
        turnstileToken: token,
        ...(menor
          ? {
              guardian: {
                name: campo('responsavel_nome').value.trim().replace(/\s+/g, ' '),
                email: campo('responsavel_email').value.trim(),
                consent: true,
              },
            }
          : {}),
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new Error(body?.error?.message || 'Não conseguimos concluir o cadastro agora. Tente de novo em instantes.');
    }
    const { status } = (await res.json()) as { status?: FounderApplyStatus };
    const mail = email.value.trim();
    if (status === 'has_account') {
      mostrarResultado(
        'Você já tem cadastro',
        `O e-mail ${mail} já tem uma conta no Take It Easy, por isso não fizemos uma nova inscrição. É só entrar na sua conta.`,
        status,
      );
    } else if (status === 'already_listed') {
      mostrarResultado(
        'Você já está na lista',
        `O e-mail ${mail} já está inscrito como Aluno Fundador, por isso não fizemos uma nova inscrição. O convite chega por e-mail antes da abertura ao público.`,
        status,
      );
    } else {
      mostrarResultado(
        `Pronto, ${apelido.value.trim()}!`,
        menor
          ? `Sua vaga de Aluno Fundador está guardada. O convite chega antes da abertura ao público, no seu e-mail e no de ${campo('responsavel_email').value.trim()}.`
          : 'Sua vaga de Aluno Fundador está guardada. Você vai receber o convite por e-mail antes da abertura ao público.',
      );
    }
  } catch (err) {
    mostrarErro(err instanceof Error ? err.message : 'Tente de novo em instantes.');
  } finally {
    resetTurnstile();
    if (btnEnviar) btnEnviar.disabled = false;
  }
});
