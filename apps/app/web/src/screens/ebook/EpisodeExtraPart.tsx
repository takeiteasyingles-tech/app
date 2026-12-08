// Optional activities offered after an episode, without a book or PDF screen.
import type { Ebook, Episode } from '@tie/shared/content/schema';
import type { ScreenProps } from '../../frame';
import { useChrome } from '../../frame';
import { loadEbook, loadEpisode, useContent } from '../../store';
import { isDesk, LoadFailed, pad2, PartFrame } from './common';
import { Five } from './Five';
import { Lead } from './Lead';

export default function EpisodeExtraPart({ params }: ScreenProps) {
  const ep = Number(params.ep);
  const part = params.part;
  const title = part === 'five' ? 'Take Five' : 'Take the Lead';
  useChrome({ tabs: true, nav: 'trilha', title });
  const { data, error } = useContent(
    async (): Promise<{ episode: Episode; materials: Ebook }> => {
      const episode = await loadEpisode(ep);
      return { episode, materials: await loadEbook(episode.ebook) };
    },
    [ep],
  );
  const back = `concluido/${ep}`;
  const kicker = `Episódio ${pad2(ep)} · Extra`;
  if (error) return <LoadFailed back={back} kicker={kicker} title={title} />;
  if (!data) return <PartFrame kick="Extra" title={title} back={back} kicker={kicker} />;
  return (
    <PartFrame kick="Extra" title={title} back={back} kicker={kicker}>
      {part === 'five' ? <Five list={data.materials.five} desk={isDesk()} ep={ep} /> : null}
      {part === 'lead' ? <Lead eb={data.materials} desk={isDesk()} /> : null}
    </PartFrame>
  );
}
