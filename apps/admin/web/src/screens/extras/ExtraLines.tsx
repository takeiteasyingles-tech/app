// Extra editor → Roteiro (PROD, spec 05 "Extra video from YouTube"): Google's AI watches the Extra's
// YouTube video by its link and writes the script: who says each line, the line in English and
// Portuguese, and when it is heard (POST /admin-api/ai/extra-lines, contracts/sceneCaptions.ts). The
// lines replace the draft's, to be reviewed in the list below: nothing is saved until Salvar.
import { adminApi } from '@tie/shared/contracts/admin';
import type { SceneCaptionsProblem } from '@tie/shared/contracts/sceneCaptions';
import { captionsMatch, shiftCaptions } from '@tie/shared/domain/captions';
import { YOUTUBE_ID_RE } from '@tie/shared/domain/youtube';
import { useEffect, useRef, useState } from 'preact/hooks';
import { call, errorMessage } from '../../api';
import type { Obj } from '../../ui/form';
import { Icon } from '../../ui/icons';
import { Button, Spinner } from '../../ui/kit';
import { confirmAction } from '../../ui/modal';
import { toast } from '../../ui/toast';

const PROBLEM: Record<SceneCaptionsProblem, string> = {
  ai_off: 'A IA está desligada em Configurações (flag ai.enabled).',
  no_key: 'Falta a chave do Google: um admin salva em Configurações → Valores do app → Provedores de IA.',
  key_refused: 'O Google recusou a chave. Confira em Configurações → Valores do app → Provedores de IA.',
  quota: 'A conta do Google chegou ao limite de uso. Tente mais tarde ou confira o plano no Google AI Studio.',
  video:
    'O Google não conseguiu abrir este vídeo. Ele precisa estar público no YouTube (não listado ou privado não serve).',
  failed: 'O Google não respondeu desta vez. Tente de novo em instantes.',
};

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const objs = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
const timed = (l: Obj) => typeof l.t === 'number' && typeof l.end === 'number';

/** The Extra's video id, when the link field holds a good one. */
export const extraVideo = (d: Obj): string | null =>
  typeof d.sceneYoutube === 'string' && YOUTUBE_ID_RE.test(d.sceneYoutube) ? d.sceneYoutube : null;

export function ExtraLines({ doc, set }: { doc: Obj; set: (fn: (d: Obj) => Obj) => void }) {
  const video = extraVideo(doc);
  const lines = objs(doc.lines);
  const hasTimes = lines.some(timed);
  const stale = hasTimes && !!video && !captionsMatch(doc.linesVideo as string | null, video);
  const cast = objs(doc.cast)
    .map((c) => str(c.name))
    .filter(Boolean);
  const outside = cast.length ? lines.filter((l) => str(l.who) && !cast.includes(str(l.who))).length : 0;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const latest = useRef(doc.lines);
  latest.current = doc.lines;
  const current = useRef(video);
  current.current = video;
  useEffect(() => () => abort.current?.abort(), []);
  // A note is about the video it was made for.
  useEffect(() => setNote(null), [video]);

  const generate = async () => {
    if (!video || busy) return;
    if (lines.length) {
      const ok = await confirmAction({
        title: 'Substituir as falas?',
        body: `As ${lines.length} falas atuais dão lugar às que a IA escrever a partir do vídeo. Nada é salvo até você clicar em Salvar.`,
        confirm: 'Gerar do vídeo',
      });
      if (!ok) return;
    }
    const before = doc.lines;
    const ac = new AbortController();
    abort.current = ac;
    setNote(null);
    setBusy(true);
    try {
      const title = str(doc.title).slice(0, 200);
      const res = await call(adminApi.sceneCaptions.extraLines, {
        body: {
          video,
          ...(title ? { title } : {}),
          cast: cast.map((n) => n.slice(0, 60)).slice(0, 40),
          script: lines
            .map((l) => str(l.en).slice(0, 400))
            .filter(Boolean)
            .slice(0, 200),
        },
        signal: ac.signal,
      });
      // The link changed while the AI was watching: these lines belong to another video.
      if (current.current !== res.video) return;
      if (res.problem) setNote({ kind: 'warn', text: PROBLEM[res.problem] });
      else if (!res.lines.length) setNote({ kind: 'warn', text: 'A IA não ouviu nenhuma fala neste vídeo.' });
      else {
        if (JSON.stringify(latest.current) !== JSON.stringify(before)) {
          setNote({ kind: 'warn', text: 'Você editou as falas durante a geração. Mantivemos suas alterações.' });
          return;
        }
        set((d) => ({ ...d, lines: res.lines, linesVideo: res.video }));
        const noPt = res.lines.filter((l) => !l.pt).length;
        const noWho = res.lines.filter((l) => !l.who || (cast.length > 0 && !cast.includes(l.who))).length;
        const todo = [noPt ? `${noPt} sem tradução` : '', noWho ? `${noWho} com personagem fora do elenco` : ''].filter(
          Boolean,
        );
        setNote({
          kind: todo.length ? 'warn' : 'ok',
          text: todo.length
            ? `${res.lines.length} falas prontas, mas ${todo.join(' e ')}: corrija abaixo, confira na prévia e salve.`
            : `Pronto: ${res.lines.length} falas com personagem, tradução e tempo. Confira na prévia e salve.`,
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

  const shift = (by: number) => set((d) => ({ ...d, lines: shiftCaptions(objs(d.lines), by) }));

  if (!video && !hasTimes) {
    return (
      <div class="xs" style={{ marginBottom: '14px' }}>
        Com um link do YouTube em Capa e cena, a IA assiste ao vídeo e escreve as falas com o tempo de cada uma.
      </div>
    );
  }
  return (
    <div
      class="stack"
      style={{ '--gap': '12px', marginBottom: '18px', paddingBottom: '18px', borderBottom: '1.5px solid var(--line)' }}
    >
      <div>
        <h2 class="h3">Falas do vídeo</h2>
        <div class="xs mt4">
          A IA assiste ao vídeo do YouTube e escreve cada fala com o personagem, a tradução e o tempo. Os nomes do
          Elenco ajudam a acertar quem fala. Confira a lista, corrija o que precisar e salve.
        </div>
      </div>
      <div class="row wrapx" style={{ '--gap': '8px' }}>
        <Button
          label={hasTimes ? 'Gerar de novo' : 'Gerar falas do vídeo'}
          icon="video"
          kind={hasTimes && !stale ? 'light' : 'navy'}
          disabled={busy || !video}
          onClick={() => void generate()}
        />
        {busy ? <Button label="Cancelar" kind="light" onClick={() => abort.current?.abort()} /> : null}
        {hasTimes && !busy ? (
          <>
            <Button label="Adiantar 0,5 s" kind="light" onClick={() => shift(-0.5)} />
            <Button label="Atrasar 0,5 s" kind="light" onClick={() => shift(0.5)} />
          </>
        ) : null}
      </div>
      {busy ? (
        <div class="ad-note bl" role="status">
          <Spinner size={16} />
          <span>A IA está assistindo ao vídeo… (pode levar 1 ou 2 minutos)</span>
        </div>
      ) : stale ? (
        <div class="ad-note" role="status">
          <Icon name="alert" size={16} />
          <span>
            Os tempos destas falas são de outro vídeo, então o roteiro não acompanha este. Gere de novo ou{' '}
            <button type="button" class="ad-linkbtn" onClick={() => set((d) => ({ ...d, linesVideo: video }))}>
              use estes tempos mesmo assim
            </button>
            .
          </span>
        </div>
      ) : note ? (
        <div class={`ad-note${note.kind === 'ok' ? ' bl' : ''}`} role="status">
          <Icon name={note.kind === 'ok' ? 'check' : 'alert'} size={16} />
          <span>{note.text}</span>
        </div>
      ) : (
        <div class="xs">
          {!video
            ? 'Sem link do YouTube, o aluno vê a imagem da cena e os tempos não são usados.'
            : hasTimes
              ? `${lines.length} falas.${outside ? ` ${outside} com personagem fora do elenco.` : ''} Se todas aparecem cedo ou tarde demais, use Atrasar ou Adiantar.`
              : 'As falas ainda não têm tempo: gere do vídeo ou preencha Início e Fim.'}
        </div>
      )}
    </div>
  );
}
