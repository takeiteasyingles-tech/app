// Episode editor → 3 · Take a Look: the bilingual captions of the YouTube scene. Google's AI watches the
// video by its link and writes every line with its times, in English and Portuguese (POST
// /admin-api/ai/scene-captions, contracts/sceneCaptions.ts). The lines go into the draft, to be reviewed
// in the list below the card: nothing is saved until Salvar.
import { adminApi } from '@tie/shared/contracts/admin';
import type { SceneCaptionsProblem } from '@tie/shared/contracts/sceneCaptions';
import { type CaptionStyle, captionsMatch, shiftCaptions } from '@tie/shared/domain/captions';
import { YOUTUBE_ID_RE } from '@tie/shared/domain/youtube';
import { useEffect, useRef, useState } from 'preact/hooks';
import { call, errorMessage } from '../../api';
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
  failed: 'O Google não respondeu desta vez. Tente de novo em instantes.',
};

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const objs = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];

export function SceneCaptions({
  doc,
  set,
  previewIndex,
}: {
  previewIndex: number;
  doc: Obj;
  set: (fn: (d: Obj) => Obj) => void;
}) {
  const video = typeof doc.sceneYoutube === 'string' && YOUTUBE_ID_RE.test(doc.sceneYoutube) ? doc.sceneYoutube : null;
  const lines = objs(doc.sceneCaptions);
  const selected = lines[previewIndex] ?? lines[0];
  const stale = lines.length > 0 && !!video && !captionsMatch(doc.sceneCaptionsVideo as string | null, video);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const latest = useRef(doc.sceneCaptions);
  latest.current = doc.sceneCaptions;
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
        confirm: 'Gerar de novo',
      });
      if (!ok) return;
    }
    const ac = new AbortController();
    abort.current = ac;
    setNote(null);
    setBusy(true);
    try {
      const title = str(doc.title).slice(0, 200);
      const res = await call(adminApi.sceneCaptions.run, {
        body: {
          video,
          ...(title ? { title } : {}),
          cast: (Array.isArray(doc.castNames) ? doc.castNames : []).map((n) => str(n).slice(0, 60)).slice(0, 40),
          script: objs(doc.dialog)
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
        if (JSON.stringify(latest.current) !== JSON.stringify(doc.sceneCaptions)) {
          setNote({ kind: 'warn', text: 'Você editou as linhas durante a geração. Mantivemos suas alterações.' });
          return;
        }
        set((d) => ({ ...d, sceneCaptions: res.lines, sceneCaptionsVideo: res.video }));
        const noPt = res.lines.filter((l) => !l.pt).length;
        setNote({
          kind: noPt ? 'warn' : 'ok',
          text: noPt
            ? `${res.lines.length} linhas prontas, mas ${noPt} sem tradução: complete o português, confira na prévia e salve.`
            : `Pronto: ${res.lines.length} linhas em inglês e português. Confira na prévia, corrija o que precisar e salve.`,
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

  const shift = (by: number) => set((d) => ({ ...d, sceneCaptions: shiftCaptions(objs(d.sceneCaptions), by) }));

  if (!video && !lines.length) return null;
  return (
    <div
      class="stack"
      style={{ '--gap': '12px', margin: '18px 0', paddingTop: '18px', borderTop: '1.5px solid var(--line)' }}
    >
      <div>
        <h2 class="h3">Legendas do vídeo</h2>
        <div class="xs mt4">
          Gere as falas com IA ou adicione uma linha manualmente. Clique no texto em inglês ou português para editar.
          Confira o trecho na prévia antes de dar play e salve o episódio.
        </div>
      </div>
      <CaptionAppearance
        line={selected && !stale ? { en: str(selected.en), pt: str(selected.pt) } : undefined}
        value={doc.sceneCaptionStyle as CaptionStyle | null}
        onChange={(sceneCaptionStyle) => set((d) => ({ ...d, sceneCaptionStyle }))}
      />
      <div class="row wrapx" style={{ '--gap': '8px' }}>
        <Button
          label={lines.length ? 'Gerar de novo' : 'Gerar legendas'}
          icon="video"
          kind={lines.length && !stale ? 'light' : 'navy'}
          disabled={busy || !video}
          onClick={() => void generate()}
        />
        {busy ? <Button label="Cancelar" kind="light" onClick={() => abort.current?.abort()} /> : null}
        {lines.length && !busy ? (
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
            Estas legendas são de outro vídeo, então o aluno não as vê. Gere de novo ou{' '}
            <button type="button" class="ad-linkbtn" onClick={() => set((d) => ({ ...d, sceneCaptionsVideo: video }))}>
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
      ) : (
        <div class="xs">
          {!video
            ? 'As legendas só aparecem com um vídeo do YouTube.'
            : lines.length
              ? `${lines.length} linhas. Se todas aparecem cedo ou tarde demais, use Atrasar ou Adiantar.`
              : 'Este vídeo ainda não tem legendas.'}
        </div>
      )}
    </div>
  );
}
