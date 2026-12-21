// The "Legendas do vídeo" card, one for every YouTube video staff caption: an episode's Take a Look
// (temporadas/SceneCaptions.tsx) and an Extra's scene (extras/ExtraCaptions.tsx). Google's AI watches the
// video by its link and writes every line with its times; the lines go into the draft, to be reviewed in
// the list the editor draws right below the card: nothing is saved until Salvar.
import type { SceneCaptionsProblem } from '@tie/shared/contracts/sceneCaptions';
import { type CaptionStyle, captionsMatch, shiftCaptions } from '@tie/shared/domain/captions';
import { YOUTUBE_ID_RE } from '@tie/shared/domain/youtube';
import { useEffect, useRef, useState } from 'preact/hooks';
import { errorMessage } from '../../api';
import type { Obj } from '../../ui/form';
import { Icon } from '../../ui/icons';
import { Button, Spinner } from '../../ui/kit';
import { confirmAction } from '../../ui/modal';
import { toast } from '../../ui/toast';
import { CaptionAppearance } from './CaptionAppearance';

const PROBLEM: Record<SceneCaptionsProblem, string> = {
  ai_off: 'A IA está desligada em Configurações (flag ai.enabled).',
  no_key: 'Falta a chave do Google: um admin salva em Configurações → Valores do app → Provedores de IA.',
  key_refused: 'O Google recusou a chave. Confira em Configurações → Valores do app → Provedores de IA.',
  quota: 'A conta do Google chegou ao limite de uso. Tente mais tarde ou confira o plano no Google AI Studio.',
  video:
    'O Google não conseguiu abrir este vídeo. Ele precisa estar público no YouTube (não listado ou privado não serve).',
  failed: 'A IA do Google falhou nas várias tentativas. Tente de novo em alguns minutos.',
};

export const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
export const objs = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
/** A line with its time in the video. */
export const isTimed = (l: Obj) => typeof l.t === 'number' && typeof l.end === 'number';

/** The document's YouTube video id, when its link field holds a good one. */
export const youtubeOf = (d: Obj): string | null =>
  typeof d.sceneYoutube === 'string' && YOUTUBE_ID_RE.test(d.sceneYoutube) ? d.sceneYoutube : null;

interface Generated {
  video: string;
  problem: SceneCaptionsProblem | null;
  detail?: string;
  lines: object[];
}

export function VideoCaptions({
  doc,
  set,
  keys,
  saves,
  previewIndex,
  run,
  flaws = () => [],
  first,
}: {
  doc: Obj;
  set: (fn: (d: Obj) => Obj) => void;
  /** Where the document keeps its lines, the video they were made for and their look. */
  keys: { lines: string; video: string; style: string };
  /** What Salvar saves, in words: "o episódio", "o Extra". */
  saves: string;
  /** The line being edited: the sample shows it. */
  previewIndex: number;
  /** Asks the AI for the lines of `video`. */
  run: (video: string, signal: AbortSignal) => Promise<Generated>;
  /** What a list of lines still misses besides translations ("2 com personagem fora do elenco"). */
  flaws?: (lines: Obj[]) => string[];
  /** The card opens its tab: no rule or gap over it. */
  first?: boolean;
}) {
  const video = youtubeOf(doc);
  const lines = objs(doc[keys.lines]);
  const timed = lines.filter(isTimed).length;
  const selected = lines[previewIndex] ?? lines[0];
  const stale = timed > 0 && !!video && !captionsMatch(doc[keys.video] as string | null, video);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const latest = useRef(doc[keys.lines]);
  latest.current = doc[keys.lines];
  const current = useRef(video);
  current.current = video;
  useEffect(() => () => abort.current?.abort(), []);
  // A note is about the video it was made for.
  useEffect(() => setNote(null), [video]);

  const generate = async () => {
    if (!video || busy) return;
    if (lines.length) {
      const ok = await confirmAction({
        title: 'Substituir as legendas?',
        body: `As ${lines.length} linhas atuais dão lugar às que a IA escrever agora. Nada é salvo até você clicar em Salvar.`,
        confirm: timed ? 'Gerar de novo' : 'Gerar legendas',
      });
      if (!ok) return;
    }
    const before = JSON.stringify(doc[keys.lines]);
    const ac = new AbortController();
    abort.current = ac;
    setNote(null);
    setBusy(true);
    try {
      const res = await run(video, ac.signal);
      // The link changed while the AI was watching: these lines belong to another video.
      if (current.current !== res.video) return;
      if (res.problem)
        setNote({
          kind: 'warn',
          text: PROBLEM[res.problem] + (res.detail ? ` Resposta do Google: ${res.detail}` : ''),
        });
      else if (!res.lines.length) setNote({ kind: 'warn', text: 'A IA não ouviu nenhuma fala neste vídeo.' });
      else {
        if (JSON.stringify(latest.current) !== before) {
          setNote({ kind: 'warn', text: 'Você editou as linhas durante a geração. Mantivemos suas alterações.' });
          return;
        }
        const made = res.lines as Obj[];
        set((d) => ({ ...d, [keys.lines]: made, [keys.video]: res.video }));
        const noPt = made.filter((l) => !l.pt).length;
        const todo = [...(noPt ? [`${noPt} sem tradução`] : []), ...flaws(made)];
        setNote({
          kind: todo.length ? 'warn' : 'ok',
          text: todo.length
            ? `${made.length} linhas prontas, mas ${todo.join(' e ')}: corrija abaixo, confira na prévia e salve.`
            : `Pronto: ${made.length} linhas em inglês e português. Confira na prévia, corrija o que precisar e salve.`,
        });
      }
    } catch (e) {
      if (ac.signal.aborted) return;
      setNote({ kind: 'warn', text: errorMessage(e) });
      toast(errorMessage(e), 'err');
    } finally {
      if (abort.current === ac) abort.current = null;
      setBusy(false);
    }
  };

  const shift = (by: number) => set((d) => ({ ...d, [keys.lines]: shiftCaptions(objs(d[keys.lines]), by) }));
  const missing = lines.length - timed;
  const todo = flaws(lines);

  return (
    <div
      class="stack"
      style={{
        '--gap': '12px',
        ...(first
          ? { marginBottom: '18px' }
          : { margin: '18px 0', paddingTop: '18px', borderTop: '1.5px solid var(--line)' }),
      }}
    >
      <div>
        <h2 class="h3">Legendas do vídeo</h2>
        <div class="xs mt4">
          Gere as falas com IA ou adicione uma linha manualmente. Clique no texto em inglês ou português para editar.
          Confira o trecho na prévia antes de dar play e salve {saves}.
        </div>
      </div>
      <CaptionAppearance
        line={selected && !stale ? { en: str(selected.en), pt: str(selected.pt) } : undefined}
        value={doc[keys.style] as CaptionStyle | null}
        onChange={(style) => set((d) => ({ ...d, [keys.style]: style }))}
      />
      <div class="row wrapx" style={{ '--gap': '8px' }}>
        <Button
          label={timed ? 'Gerar de novo' : 'Gerar legendas'}
          icon="video"
          kind={timed && !stale ? 'light' : 'navy'}
          disabled={busy || !video}
          onClick={() => void generate()}
        />
        {busy ? <Button label="Cancelar" kind="light" onClick={() => abort.current?.abort()} /> : null}
        {timed && !busy ? (
          <>
            <Button label="Adiantar 0,5 s" kind="light" onClick={() => shift(-0.5)} />
            <Button label="Atrasar 0,5 s" kind="light" onClick={() => shift(0.5)} />
          </>
        ) : null}
      </div>
      {busy ? (
        <div class="ad-note bl" role="status">
          <Spinner size={16} />
          <span>A IA está assistindo ao vídeo… (costuma levar 1 ou 2 minutos; até 4 se o Google estiver cheio)</span>
        </div>
      ) : stale ? (
        <div class="ad-note" role="status">
          <Icon name="alert" size={16} />
          <span>
            Estas legendas são de outro vídeo, então o aluno não as vê. Gere de novo ou{' '}
            <button type="button" class="ad-linkbtn" onClick={() => set((d) => ({ ...d, [keys.video]: video }))}>
              use estas mesmo assim
            </button>
            .
          </span>
        </div>
      ) : note ? (
        <div class={`ad-note${note.kind === 'ok' ? ' bl' : ''}`} role="status">
          <Icon name={note.kind === 'ok' ? 'check' : 'alert'} size={16} />
          <span>{note.text}</span>
        </div>
      ) : video && missing ? (
        <div class="ad-note" role="status">
          <Icon name="alert" size={16} />
          <span>
            {timed
              ? `${missing} de ${lines.length} linhas estão sem tempo e não aparecem sobre o vídeo: preencha Início e Fim.`
              : `As ${lines.length} linhas abaixo não têm tempo, então o aluno assiste sem legenda. Gere as legendas ou preencha Início e Fim.`}
          </span>
        </div>
      ) : (
        <div class="xs">
          {!video
            ? 'As legendas só aparecem com um vídeo do YouTube.'
            : lines.length
              ? `${lines.length} linhas sincronizadas com o vídeo.${todo.length ? ` ${todo.join(' e ')}.` : ''} Se todas aparecem cedo ou tarde demais, use Atrasar ou Adiantar.`
              : 'Este vídeo ainda não tem legendas.'}
        </div>
      )}
    </div>
  );
}
