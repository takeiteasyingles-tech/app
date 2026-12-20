// Extras: the catalogue of series, novelas, films, animes… (cover, scene, cast, script lines and
// vocabulary), with premiere / locked / premium flags and draft or published status. PROD (0028): the
// scene may be a YouTube video, captioned right under its link as in the episodes (ExtraCaptions.tsx).
import { adminContentApi, type ExtraRow, ExtraEdit as ExtraSchema } from '@tie/shared/contracts/admin';
import { type CaptionLine, captionsMatch } from '@tie/shared/domain/captions';
import { YoutubeFrame } from '@tie/ui/components';
import { useMemo, useState } from 'preact/hooks';
import { call } from '../../api';
import { go, setQuery } from '../../router';
import { useLoad } from '../../ui/async';
import type { Obj, Spec } from '../../ui/form';
import { Async, Button, Empty, Field, FilterChips, Page, Pill, SearchBox } from '../../ui/kit';
import { useMedia } from '../../ui/media';
import { type Col, Table } from '../../ui/table';
import { zodErrors } from '../../ui/validate';
import { YoutubeLinkInput } from '../../ui/videoSource';
import { CreateModal, type CrudApi, crud, DraftNote, keysOf, PubPill, patchOf, pick, slugify } from '../content/common';
import { DocEditor, tabFinder } from '../content/DocEditor';
import { type Options, useOptions } from '../content/options';
import { isTimed, youtubeOf } from '../content/VideoCaptions';
import type { ScreenProps } from '../registry';
import { ExtraCaptions } from './ExtraCaptions';

const C = adminContentApi;
const KEYS = keysOf(ExtraSchema.create);

const FORMAT_LABEL: Record<string, string> = {
  series: 'Séries',
  novelas: 'Novelas',
  filmes: 'Filmes',
  animes: 'Animes',
  musica: 'Música',
  games: 'Games',
};

/** A format key in words: the list above, then the onboarding list's label, then the key. */
export function formatLabel(key: string, formats: readonly (readonly [string, string])[] = []): string {
  return FORMAT_LABEL[key] ?? formats.find(([k]) => k === key)?.[1] ?? key;
}

function specsFor(o: Options): Record<string, readonly Spec[]> {
  return {
    geral: [
      {
        t: 'text',
        k: 'id',
        label: 'Identificador',
        ro: true,
        mono: true,
        hint: 'Faz parte do endereço (#/extra/id). Não muda.',
      },
      { t: 'text', k: 'title', label: 'Título' },
      {
        t: 'select',
        k: 'status',
        label: 'Situação',
        options: [
          ['draft', 'Rascunho'],
          ['published', 'Publicado'],
        ],
      },
      o.formats.length
        ? {
            t: 'select',
            k: 'format',
            label: 'Formato',
            options: o.formats.map(([k, l]) => [k, FORMAT_LABEL[k] ?? l] as const),
          }
        : { t: 'text', k: 'format', label: 'Formato', hint: 'series, novelas, filmes, animes, musica ou games.' },
      { t: 'text', k: 'kind', label: 'Tipo (rótulo)', opt: 'null', hint: 'Ex.: "Sitcom", "Filme · suspense".' },
      { t: 'text', k: 'epLabel', label: 'Episódio / parte', opt: 'null', hint: 'Ex.: "T1 · Ep. 3 · The Wrong Order".' },
      { t: 'text', k: 'level', label: 'Nível (rótulo)', opt: 'null', hint: 'Ex.: "A1–A2".' },
      {
        t: 'select',
        k: 'cefr',
        label: 'Nível para recomendar',
        opt: 'null',
        num: true,
        options: [
          ['1', '1 · iniciante (A1)'],
          ['2', '2 · básico (A2)'],
          ['3', '3 · intermediário (B1)'],
        ],
      },
      { t: 'text', k: 'dur', label: 'Duração', opt: 'null', hint: 'Ex.: "8 min".' },
      { t: 'int', k: 'sort', label: 'Ordem no catálogo' },
      { t: 'text', k: 'synopsis', label: 'Sinopse', opt: 'null', rows: 3 },
      {
        t: 'strings',
        k: 'genres',
        label: 'Gêneros',
        suggest: o.genres,
        hint: 'As chaves do cadastro (gostos do aluno).',
      },
      { t: 'strings', k: 'themes', label: 'Temas', suggest: o.themes },
      { t: 'bool', k: 'premiere', label: 'Estreia', hint: 'Aparece na prateleira de estreias.' },
      { t: 'bool', k: 'locked', label: 'Bloqueado', hint: 'Aparece com cadeado ("Sexta").' },
      { t: 'bool', k: 'premium', label: 'Premium', hint: 'Só abre para planos com Extras premium.' },
    ],
    midia: [
      { t: 'media', k: 'coverMedia', label: 'Capa (2:3)', kind: 'image', opt: 'null' },
      { t: 'media', k: 'sceneMedia', label: 'Imagem da cena (16:9)', kind: 'image', opt: 'null' },
      {
        t: 'custom',
        k: 'sceneYoutube',
        label: 'Vídeo do YouTube',
        render: ({ value, set, id, err }) => (
          <Field
            id={id}
            label="Vídeo do YouTube"
            hint="Opcional. Com o link, o aluno assiste ao vídeo e o roteiro acompanha. A imagem da cena fica de reserva."
            err={err}
            opt
            wide
          >
            <YoutubeLinkInput
              id={id}
              value={typeof value === 'string' ? value : null}
              err={err}
              note="toca no Extra no lugar da imagem."
              onValue={(v) => set(v)}
            />
          </Field>
        ),
      },
      {
        // With a YouTube video the Extra's lines are its captions: each one has when it is heard (0028).
        t: 'list',
        k: 'lines',
        label: 'Editar legendas e traduções',
        item: 'linha',
        inline: true,
        paired: true,
        when: (d) => !!youtubeOf(d),
        of: [
          { t: 'num', k: 't', label: 'Início', min: 0, step: 0.1, opt: 'undef' },
          { t: 'num', k: 'end', label: 'Fim (s)', min: 0, step: 0.1, opt: 'undef' },
          { t: 'text', k: 'who', label: 'Quem' },
          { t: 'text', k: 'en', label: 'Inglês', rows: 2 },
          { t: 'text', k: 'pt', label: 'Tradução', rows: 2 },
        ],
      },
    ],
    elenco: [
      {
        t: 'list',
        k: 'cast',
        label: 'Elenco',
        item: 'personagem',
        inline: true,
        make: () => ({ name: '', initials: '', color: '#2A6FF5' }),
        of: [
          { t: 'text', k: 'name', label: 'Nome' },
          { t: 'text', k: 'initials', label: 'Iniciais' },
          { t: 'text', k: 'color', label: 'Cor (#RRGGBB)', mono: true },
        ],
      },
      {
        t: 'text',
        k: 'dub',
        label: 'Personagem para dublar',
        opt: 'null',
        hint: 'O aluno dubla as falas deste personagem.',
      },
    ],
    roteiro: [
      {
        t: 'list',
        k: 'lines',
        label: 'Falas',
        item: 'fala',
        inline: true,
        when: (d) => !youtubeOf(d),
        of: [
          { t: 'text', k: 'who', label: 'Quem' },
          { t: 'text', k: 'en', label: 'Inglês' },
          { t: 'text', k: 'pt', label: 'Tradução' },
        ],
      },
    ],
    vocab: [
      {
        t: 'list',
        k: 'vocab',
        label: 'Vocabulário da cena',
        item: 'palavra',
        inline: true,
        of: [
          { t: 'text', k: 'en', label: 'Inglês' },
          { t: 'text', k: 'pt', label: 'Tradução' },
        ],
      },
    ],
  };
}

const TABS = [
  ['geral', 'Geral'],
  ['midia', 'Capa e cena'],
  ['elenco', 'Elenco'],
  ['roteiro', 'Roteiro'],
  ['vocab', 'Vocabulário'],
] as const;

/** The lines as captions over the preview video, when their times belong to it. */
function captionsOf(d: ExtraRow, video: string): CaptionLine[] {
  if (!captionsMatch(d.linesVideo, video)) return [];
  return d.lines
    .filter((l) => typeof l.t === 'number' && typeof l.end === 'number' && l.end > l.t)
    .map((l) => ({ t: l.t as number, end: l.end as number, en: l.en, pt: l.pt }))
    .sort((a, b) => a.t - b.t);
}

function Preview({ d, row }: { d: ExtraRow; row: number }) {
  const cover = useMedia(d.coverMedia);
  const scene = useMedia(d.sceneMedia);
  const video = youtubeOf(d as unknown as Obj);
  const captions = video ? captionsOf(d, video) : [];
  // Before play the picture shows the line being edited, as in the episode's preview.
  const picked = d.lines[row];
  const line = picked && isTimed(picked as unknown as Obj) ? (picked as CaptionLine) : captions[0];
  return (
    <aside class="ad-preview" aria-label="Prévia para o aluno">
      <span class="lbl">Prévia no app</span>
      <div class="ad-phone">
        <div class="ad-phone-in navy on-navy">
          <div class="row top" style={{ '--gap': '14px' }}>
            <div class="cover">
              <div class="art">
                {cover ? <img src={cover.url} alt="" /> : null}
                {d.level ? <span class="pill lvl lv">{d.level}</span> : null}
              </div>
              <div class="ttl">{d.title}</div>
              <div class="why">{d.kind ?? ''}</div>
            </div>
            <div class="stack grow" style={{ '--gap': '6px' }}>
              {d.premiere ? <Pill label="Estreia" tone="or" /> : null}
              {d.premium ? <Pill label="Premium" tone="gold" /> : null}
              <span class="xs">{[d.epLabel, d.dur].filter(Boolean).join(' · ')}</span>
            </div>
          </div>
          {video ? (
            <div class="ad-pyt">
              <YoutubeFrame
                id={video}
                title={`${d.title} (YouTube)`}
                captions={captions}
                captionStyle={d.captionStyle}
                previewLine={line}
              />
            </div>
          ) : scene ? (
            <div class="scene">
              <div class="img" style={{ backgroundImage: `url("${scene.url}")`, animation: 'none' }} />
            </div>
          ) : null}
          {d.synopsis ? <p class="p">{d.synopsis}</p> : null}
          {d.lines.length ? (
            <div class="lines">
              {d.lines.slice(0, 8).map((l, i) => (
                <div key={i} class={`line${l.who === d.dub ? ' dub' : ''}`}>
                  <div class="who">{l.who.toUpperCase()}</div>
                  <div class="en">{l.en}</div>
                  <div class="pt">{l.pt}</div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </aside>
  );
}

export function ExtraEdit({ params, q }: ScreenProps) {
  const id = params.id ?? '';
  const o = useOptions();
  const specs = useMemo(() => specsFor(o), [o]);
  const all = useMemo(() => Object.values(specs).flat(), [specs]);
  const tabOf = useMemo(() => tabFinder(specs, 'geral'), [specs]);
  return (
    <DocEditor<Obj>
      load={async (signal) => pick((await crud.get<Obj>(C.extras as CrudApi, id, signal)).item, KEYS)}
      deps={[id]}
      title={(d) => String(d.title || id)}
      kicker="Extra"
      back={params.ep ? `conteudo/episodios/${params.ep}` : 'conteudo/temporadas'}
      noun="Extra"
      tabs={TABS}
      tab={q.aba}
      specs={specs}
      allSpecs={all}
      // The lines are edited as captions under the video, or in Roteiro when there is none.
      tabOf={(path, d) => (/^lines\b/.test(path) ? (youtubeOf(d) ? 'midia' : 'roteiro') : tabOf(path))}
      idp="ex"
      header={(d) => <PubPill status={d.status as 'draft' | 'published'} />}
      validate={(d) => {
        const out = zodErrors(ExtraSchema.create, d);
        (d.cast as ExtraRow['cast']).forEach((c, i) => {
          if (!/^#[0-9A-Fa-f]{6}$/.test(c.color)) out[`cast.${i}.color`] = 'Use uma cor #RRGGBB.';
        });
        // The times are only on screen, and only used, with a video.
        (youtubeOf(d) ? (d.lines as ExtraRow['lines']) : []).forEach((l, i) => {
          if ((l.t == null) !== (l.end == null))
            out[`lines.${i}.${l.t == null ? 't' : 'end'}`] = 'Preencha início e fim.';
          else if (l.t != null && l.end != null && l.end <= l.t)
            out[`lines.${i}.end`] = 'O fim precisa vir depois do início.';
        });
        return out;
      }}
      persist={async (base, d) => {
        const patch = patchOf(base, d, KEYS);
        if (!Object.keys(patch).length) return d;
        return pick((await crud.update<Obj>(C.extras as CrudApi, id, patch)).item, KEYS);
      }}
      insert={{
        before: 'lines',
        render: (d, set, tab, row) => {
          const video = youtubeOf(d);
          if (tab === 'midia') return video ? <ExtraCaptions doc={d} set={set} previewIndex={row} /> : null;
          return (
            <div class="xs" style={{ marginBottom: '14px' }}>
              {video ? (
                <>
                  As falas deste Extra são as legendas do vídeo.{' '}
                  <button type="button" class="ad-linkbtn" onClick={() => setQuery({ aba: 'midia' })}>
                    Editar em Capa e cena
                  </button>
                </>
              ) : (
                'Com um link do YouTube em Capa e cena, a IA assiste ao vídeo e escreve as falas com o tempo de cada uma.'
              )}
            </div>
          );
        },
      }}
      preview={(d, _tab, row) => <Preview d={d as unknown as ExtraRow} row={row} />}
      remove={{
        id,
        body: 'Some do rascunho. Se algum aluno já assistiu, o servidor recusa: mude para Rascunho em vez de excluir.',
        run: () => crud.remove(C.extras as CrudApi, id),
        after: params.ep ? `conteudo/episodios/${params.ep}` : 'conteudo/temporadas',
      }}
    />
  );
}

function Cover({ id }: { id: string | null }) {
  const m = useMedia(id);
  return m ? <img class="ad-thumb" src={m.url} alt="" loading="lazy" /> : <span class="ad-thumb" aria-hidden="true" />;
}

export function Extras({ q }: ScreenProps) {
  const load = useLoad((signal) => call(C.extras.list, { query: {}, signal }), []);
  const o = useOptions();
  const [creating, setCreating] = useState(false);
  const fmt = q.formato ?? '';
  const search = (q.q ?? '').toLowerCase();
  const all = load.data?.items ?? [];
  const formats = [...new Set(all.map((e) => e.format))];
  const rows = all.filter(
    (e) => (!fmt || e.format === fmt) && (!search || `${e.id} ${e.title}`.toLowerCase().includes(search)),
  );
  const cols: Col<ExtraRow>[] = [
    {
      key: 't',
      label: 'Extra',
      cell: (e) => (
        <span class="row" style={{ '--gap': '12px' }}>
          <Cover id={e.coverMedia} />
          <span class="ad-cell2">
            {e.title.trim() ? <span>{e.title}</span> : <i class="ad-untitled">Sem título</i>}
            <span class="xs">{[e.kind, e.epLabel].filter(Boolean).join(' · ')}</span>
          </span>
        </span>
      ),
    },
    { key: 'f', label: 'Formato', cell: (e) => formatLabel(e.format, o.formats) },
    { key: 'lv', label: 'Nível', cell: (e) => e.level ?? '—' },
    {
      key: 'flags',
      label: 'Marcas',
      cell: (e) => (
        <span class="ad-pills">
          {e.premiere ? <Pill label="Estreia" tone="or" /> : null}
          {e.locked ? <Pill label="Bloqueado" icon="lock" /> : null}
          {e.premium ? <Pill label="Premium" tone="gold" /> : null}
          {!e.premiere && !e.locked && !e.premium ? <span class="xs">—</span> : null}
        </span>
      ),
    },
    { key: 'l', label: 'Falas', cls: 'num', cell: (e) => String(e.lines.length), desktopOnly: true },
    { key: 's', label: 'Situação', cell: (e) => <PubPill status={e.status} /> },
  ];
  return (
    <Page
      title="Extras"
      kicker="Conteúdo"
      actions={<Button label="Novo Extra" icon="plus" onClick={() => setCreating(true)} />}
      bar={
        <div class="ad-filters">
          <SearchBox
            value={q.q ?? ''}
            onValue={(v) => setQuery({ q: v })}
            placeholder="Buscar por título ou id"
            id="ex-q"
          />
          <FilterChips
            label="Formato"
            value={fmt}
            onChange={(v) => setQuery({ formato: v })}
            options={[
              ['', 'Todos', all.length] as const,
              ...formats.map((f) => [f, formatLabel(f, o.formats), all.filter((e) => e.format === f).length] as const),
            ]}
          />
        </div>
      }
    >
      <DraftNote />
      <Async load={load}>
        {() =>
          rows.length ? (
            <Table
              rows={rows}
              cols={cols}
              rowKey={(e) => e.id}
              href={(e) => `conteudo/extras/${e.id}`}
              caption="Extras"
            />
          ) : (
            <Empty
              icon="tv"
              title={all.length ? 'Nenhum Extra com esses filtros.' : 'Nenhum Extra ainda.'}
              body={all.length ? 'Tente outra busca ou outro formato.' : 'Crie o primeiro pelo botão Novo Extra.'}
            />
          )
        }
      </Async>
      {creating ? (
        <CreateModal
          noun="Extra"
          idLabel="Identificador"
          idHint="Letras minúsculas, números e hífen (vira o endereço #/extra/…)."
          onClose={() => setCreating(false)}
          create={async (id, title) => {
            await call(C.extras.create, {
              body: {
                id: slugify(id) || id,
                title,
                kind: null,
                format: formats[0] ?? 'series',
                genres: [],
                themes: [],
                level: null,
                cefr: 1,
                epLabel: null,
                dur: null,
                coverMedia: null,
                sceneMedia: null,
                synopsis: null,
                cast: [],
                dub: null,
                premiere: false,
                locked: false,
                premium: false,
                lines: [],
                vocab: [],
                sceneYoutube: null,
                linesVideo: null,
                captionStyle: null,
                sort: all.reduce((m, e) => Math.max(m, e.sort), 0) + 1,
                status: 'draft',
              },
            });
            go(`conteudo/extras/${slugify(id) || id}`);
          }}
        />
      ) : null}
    </Page>
  );
}
