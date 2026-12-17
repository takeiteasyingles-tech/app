// A video field that takes either an uploaded file (a media id) or a YouTube link (PROD, migration
// 0020, spec 05 "Scene video from YouTube"). The two values live in sibling keys of the row; choosing
// one source clears the other, and flipping back restores what that source had in this edit. The
// link is normalized to the video id here when it parses; otherwise the raw text goes to the row and
// the contract's own check (shown under the field) says what is wrong.
import { youtubeId, youtubeWatchUrl } from '@tie/shared/domain/youtube';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './icons';
import { Button, Seg, TextIn } from './kit';
import { MediaField } from './media';

type Source = 'file' | 'yt';

export function VideoSourceField({
  id,
  media,
  yt,
  onMedia,
  onYt,
  err,
  ytErr,
}: {
  id: string;
  media: string | null;
  yt: string | null;
  onMedia: (v: string | null) => void;
  onYt: (v: string | null) => void;
  err?: string | null;
  ytErr?: string | null;
}) {
  const [source, setSource] = useState<Source>(yt ? 'yt' : 'file');
  // What the other source held, so a flip back and forth loses nothing.
  const kept = useRef<{ media: string | null; yt: string | null }>({ media: null, yt: null });

  // A reload or "Descartar" replaces the row: follow it.
  useEffect(() => {
    if (yt) setSource('yt');
  }, [yt]);
  useEffect(() => {
    if (media) setSource('file');
  }, [media]);

  const pick = (next: Source) => {
    if (next === source) return;
    if (next === 'yt') {
      kept.current.media = media;
      if (media) onMedia(null);
      if (kept.current.yt) onYt(kept.current.yt);
    } else {
      kept.current.yt = yt;
      if (yt) onYt(null);
      if (kept.current.media) onMedia(kept.current.media);
    }
    setSource(next);
  };

  return (
    <div class="stack ad-vsrc" style={{ '--gap': '8px' }}>
      <Seg
        label="Origem do vídeo"
        value={source}
        options={[
          ['file', 'Enviar arquivo'],
          ['yt', 'Link do YouTube'],
        ]}
        onChange={pick}
      />
      {source === 'file' ? (
        <MediaField id={id} kind="video" value={media} err={err} onChange={onMedia} />
      ) : (
        <YoutubeLinkInput
          id={id}
          value={yt}
          err={ytErr}
          onValue={(v) => {
            if (v && youtubeId(v) === v && media) onMedia(null);
            onYt(v);
          }}
        />
      )}
    </div>
  );
}

/**
 * A YouTube link typed or pasted: the video id goes to the row when the link parses, else the raw text
 * (the contract's check, shown under the field, says what is wrong). Also used alone by the Extra editor.
 */
export function YoutubeLinkInput({
  id,
  value: yt,
  err: ytErr,
  onValue,
  note = 'toca no app pelo player do YouTube.',
}: {
  id: string;
  value: string | null;
  err?: string | null;
  onValue: (v: string | null) => void;
  /** After "Vídeo do YouTube <id> ·" when the link is good. */
  note?: string;
}) {
  const shown = (v: string | null) => (v && youtubeId(v) === v ? youtubeWatchUrl(v) : (v ?? ''));
  const [text, setText] = useState(shown(yt));
  // A reload or "Descartar" replaces the row: follow it.
  useEffect(() => {
    setText((cur) => (youtubeId(cur) === yt && yt ? cur : shown(yt)));
  }, [yt]);
  const typed = (raw: string) => {
    setText(raw);
    const s = raw.trim();
    if (!s) return onValue(null);
    onValue(youtubeId(s) ?? s);
  };
  const valid = !!yt && youtubeId(yt) === yt;
  return (
    <div class={`ad-mfield${ytErr ? ' bad' : ''}`}>
      <div class="grow stack" style={{ '--gap': '6px', minWidth: '0' }}>
        <TextIn
          id={id}
          type="url"
          inputMode="url"
          value={text}
          placeholder="https://www.youtube.com/watch?v=…"
          autoComplete="off"
          spellcheck={false}
          err={ytErr}
          onValue={typed}
        />
        {valid ? (
          <span class="xs row" style={{ '--gap': '6px' }}>
            <Icon name="check" size={14} />
            <span>
              Vídeo do YouTube <b class="ad-mono">{yt}</b> · {note}
            </span>
          </span>
        ) : (
          <span class="xs">Aceita youtube.com/watch?v=…, youtu.be/…, youtube.com/shorts/… e /embed/….</span>
        )}
      </div>
      {yt ? (
        <Button
          ariaLabel="Remover o link"
          icon="close"
          kind="light"
          onClick={() => {
            setText('');
            onValue(null);
          }}
        />
      ) : null}
    </div>
  );
}
