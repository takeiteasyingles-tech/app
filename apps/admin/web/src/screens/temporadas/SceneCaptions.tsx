// Episode editor → 3 · Take a Look: the bilingual captions of the YouTube scene (POST
// /admin-api/ai/scene-captions, contracts/sceneCaptions.ts), in the card shared with the Extras.
import { adminApi } from '@tie/shared/contracts/admin';
import { call } from '../../api';
import type { Obj } from '../../ui/form';
import { objs, str, VideoCaptions, youtubeOf } from '../content/VideoCaptions';

const KEYS = { lines: 'sceneCaptions', video: 'sceneCaptionsVideo', style: 'sceneCaptionStyle' };

export function SceneCaptions({
  doc,
  set,
  previewIndex,
}: {
  previewIndex: number;
  doc: Obj;
  set: (fn: (d: Obj) => Obj) => void;
}) {
  if (!youtubeOf(doc) && !objs(doc.sceneCaptions).length) return null;
  return (
    <VideoCaptions
      doc={doc}
      set={set}
      keys={KEYS}
      saves="o episódio"
      previewIndex={previewIndex}
      run={(video, signal) => {
        const title = str(doc.title).slice(0, 200);
        return call(adminApi.sceneCaptions.run, {
          body: {
            video,
            ...(title ? { title } : {}),
            cast: (Array.isArray(doc.castNames) ? doc.castNames : []).map((n) => str(n).slice(0, 60)).slice(0, 40),
            script: objs(doc.dialog)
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
