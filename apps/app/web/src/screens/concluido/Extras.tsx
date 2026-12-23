// PROD (spec 05 "Take Some Extras at the end of every episode", "Step names"): the extras (Culture, Mic,
// FLIX) the episode offers, on its Concluído screen, as the prototype's hub showed them: one card each,
// with its meta and an orange "Abrir" button (the whole card is the link). Which ones show is the episode's
// choice (Materials.extrasOn, admin → Extras); their content lives on its materials row.
import { EPISODE_EXTRAS, type EpisodeExtraKey } from '@tie/shared/constants';
import type { EpisodeExtraCard, Materials } from '@tie/shared/content/schema';
import { Icon } from '@tie/ui';
import { layoutOf } from '../../shell';
import { loadMaterials, state, useContent } from '../../store';

type Part = EpisodeExtraKey;

/** Which extra a card is, from its route ("extras/five"); no route = FLIX. */
function partOf(x: EpisodeExtraCard): Part {
  const m = /\/(five|lead)$/.exec(x.go);
  return (m?.[1] as Part | undefined) ?? 'out';
}

/** The extra has something to open (pages, a conversation, cards); FLIX always shows. */
function hasContent(eb: Materials, p: Part): boolean {
  if (p === 'five') return eb.five.length > 0;
  if (p === 'lead') return eb.lead.length > 0;
  return true;
}

export function EpisodeExtras({ ep, materials }: { ep: number; materials: number | null | undefined }) {
  const { data: eb } = useContent<Materials>(
    () => (materials ? loadMaterials(materials) : Promise.reject(new Error('none'))),
    [materials],
  );
  if (!eb) return null;
  const on = new Set<Part>(eb.extrasOn ?? EPISODE_EXTRAS);
  const cards = eb.extrasCards.filter((x) => on.has(partOf(x)) && hasContent(eb, partOf(x)));
  if (!cards.length) return null;
  const desk = layoutOf(state.value) === 'desktop';
  return (
    <div class="stack" style={{ '--gap': '8px' }}>
      <div class="lbl">Extras · opcionais</div>
      <div style={{ display: 'grid', gridTemplateColumns: desk ? '1fr 1fr' : '1fr', gap: '10px' }}>
        {cards.map((x) => {
          const part = partOf(x);
          const go = part === 'lead' ? 'maggie' : part === 'five' ? `episodio/${ep}/extras/five` : 'extra';
          return (
            <a key={x.name} href={`#/${go}`} class="card stack" style={{ '--gap': '6px' }}>
              <div class="row between base">
                <span class="h3">{x.name}</span>
                {x.meta ? <span class="pill bl">{x.meta}</span> : null}
              </div>
              <div class="sm" style={{ fontWeight: '700' }}>
                {x.pt}
              </div>
              <div class="p">{x.desc}</div>
              <span class="btn compact block cc-exgo">
                {`Abrir ${x.name}`}
                <Icon name="next" size={18} />
              </span>
            </a>
          );
        })}
      </div>
    </div>
  );
}
