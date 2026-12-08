// Old Take Five bookmarks redirect to the episode activity after the book routes were retired.
import { useEffect } from 'preact/hooks';
import type { ScreenProps } from '../../frame';
import { replace } from '../../router';
import { loadEbook } from '../../store';

export default function LegacyFive({ params }: ScreenProps) {
  const ebook = Number(params.ebook);
  useEffect(() => {
    let active = true;
    void loadEbook(ebook).then(
      (materials) => {
        if (active) replace(`episodio/${materials.episodes[0] ?? ebook}/extras/five`);
      },
      () => {
        if (active) replace('trilha');
      },
    );
    return () => {
      active = false;
    };
  }, [ebook]);
  return null;
}
