// Extra editor → Roteiro (PROD, spec 05 "Extra video from YouTube"): the captions of the Extra's
// YouTube video, in the card shared with the episodes. They are the Extra's own lines: the AI also says who
// speaks each one (POST /admin-api/ai/extra-lines, contracts/sceneCaptions.ts).
import { adminApi } from '@tie/shared/contracts/admin';
import { call } from '../../api';
import type { Obj } from '../../ui/form';
import { objs, str, VideoCaptions } from '../content/VideoCaptions';

const KEYS = { lines: 'lines', video: 'linesVideo', style: 'captionStyle' };

export function ExtraCaptions({
  doc,
  set,
  previewIndex,
}: {
  previewIndex: number;
  doc: Obj;
  set: (fn: (d: Obj) => Obj) => void;
}) {
  const cast = objs(doc.cast)
    .map((c) => str(c.name))
    .filter(Boolean);
  return (
    <VideoCaptions
      doc={doc}
      set={set}
      keys={KEYS}
      saves="o Extra"
      first
      previewIndex={previewIndex}
      flaws={(lines) => {
        const outside = cast.length ? lines.filter((l) => !cast.includes(str(l.who))).length : 0;
        return outside ? [`${outside} com personagem fora do elenco`] : [];
      }}
      run={(video, signal) => {
        const title = str(doc.title).slice(0, 200);
        return call(adminApi.sceneCaptions.extraLines, {
          body: {
            video,
            ...(title ? { title } : {}),
            cast: cast.map((n) => n.slice(0, 60)).slice(0, 40),
            script: objs(doc.lines)
              .map((l) => str(l.en).slice(0, 400))
              .filter(Boolean)
              .slice(0, 200),
          },
          signal,
        });
      }}
    />
  );
}
