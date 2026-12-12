// Names from before migration 0025 (spec 05 "Episode materials"), the only code that still knows them:
// releases published, backups made and writes queued offline before it carry the old shape, and they
// must keep working. Everything is upgraded to the current shape where it is read; nothing is written
// in the old one.
import { EPISODE_EXTRAS } from './constants';

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

function rename(o: Json, from: string, to: string): void {
  if (!(from in o)) return;
  if (!(to in o)) o[to] = o[from];
  delete o[from];
}

const knownExtras = (v: unknown): unknown =>
  Array.isArray(v) ? v.filter((x) => (EPISODE_EXTRAS as readonly unknown[]).includes(x)) : v;

const text = (c: Json): Json =>
  typeof c.desc === 'string' ? { desc: c.desc.replace('deste e-book', 'deste episódio') } : {};

/** Extras cards: the retired route "ebook/1/five" is "extras/five"; the "real" extra is gone. */
export const upgradeExtrasCards = (v: unknown): unknown =>
  Array.isArray(v)
    ? v
        .filter((c) => !(isObj(c) && typeof c.go === 'string' && c.go.endsWith('/real')))
        .map((c) =>
          isObj(c) && typeof c.go === 'string'
            ? { ...c, ...text(c), go: c.go.replace(/^ebook\/\d+\/(five|lead)$/, 'extras/$1') }
            : c,
        )
    : v;

const BOOK = /e-book/i;
/** "A seguir": a card that led to the book's page leads to the next episode (same rules as 0025). */
export function upgradeDone(v: unknown, num: number, nextTitle: string): unknown {
  if (!isObj(v)) return v;
  const s = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : '');
  const out: Json = { ...v };
  if (s('go').startsWith('ebook') || BOOK.test(s('nextTitle'))) {
    Object.assign(out, { nextNum: String(num + 1).padStart(2, '0'), nextTitle, cta: '', go: '' });
  }
  if (BOOK.test(s('nextSub')) || /Take it for Real/i.test(s('nextSub'))) out.nextSub = 'Próximo episódio';
  if (BOOK.test(s('nextNote'))) out.nextNote = '';
  if (BOOK.test(s('cta'))) out.cta = '';
  for (const k of Object.keys(out)) {
    if (typeof out[k] === 'string') out[k] = (out[k] as string).replaceAll(', Take it for Real', '');
  }
  return out;
}

// ---------- Releases (R2 content/{ver}/*, content_releases.manifest) ----------

/** A release manifest in the current shape (`files.materials`). */
export function upgradeManifest(v: unknown): unknown {
  if (!isObj(v) || !isObj(v.files) || !('ebooks' in v.files)) return v;
  const files = { ...v.files };
  rename(files, 'ebooks', 'materials');
  return { ...v, files };
}

/** The name a current content file had in an older release, or null when it did not change. */
export function legacyContentFile(file: string): string | null {
  const n = /^materials\/(\d+)\.json$/.exec(file)?.[1];
  return n ? `ebook/${n}.json` : null;
}

/** The text of content/{ver}/{file} in the current shape; the same string when it already is. */
export function upgradeContentFile(file: string, source: string): string {
  const kind =
    file === 'catalog.json' ? 'catalog' : file.startsWith('ep/') ? 'ep' : file.startsWith('materials/') ? 'mat' : '';
  if (!kind) return source;
  const v: unknown = JSON.parse(source);
  if (!isObj(v)) return source;
  if (kind === 'catalog') {
    delete v.ebooks;
    if (Array.isArray(v.episodes)) {
      for (const e of v.episodes) {
        if (!isObj(e)) continue;
        rename(e, 'ebook', 'materials');
        if ('extras' in e) e.extras = knownExtras(e.extras);
      }
    }
  } else if (kind === 'ep') {
    rename(v, 'ebook', 'materials');
    for (const k of ['ebookEps', 'ebookTitle', 'scope']) delete v[k];
    const num = Number(v.num);
    v.done = upgradeDone(v.done, num, `Episódio ${num + 1}`);
  } else {
    for (const k of ['title', 'epsLabel', 'scope', 'real', 'pdf', 'teaser']) delete v[k];
    if ('extrasOn' in v) v.extrasOn = knownExtras(v.extrasOn);
    if ('extrasCards' in v) v.extrasCards = upgradeExtrasCards(v.extrasCards);
  }
  return JSON.stringify(v);
}

// ---------- Backups ----------

export interface TableDumpLike {
  columns: string[];
  rows: unknown[][];
}

const TABLES: Readonly<Record<string, string>> = {
  ebooks: 'episode_materials',
  ebook_test_questions: 'episode_test_questions',
  ebook_test_answers: 'episode_test_answers',
  ebook_test_results: 'episode_test_results',
};

function mapJson(dump: TableDumpLike, column: string, fn: (v: unknown, row: unknown[]) => unknown): TableDumpLike {
  const i = dump.columns.indexOf(column);
  if (i < 0) return dump;
  const rows = dump.rows.map((row) => {
    if (typeof row[i] !== 'string') return row;
    const out = [...row];
    try {
      out[i] = JSON.stringify(fn(JSON.parse(row[i]), row));
    } catch {
      return row; // not JSON: restored as it is
    }
    return out;
  });
  return { columns: dump.columns, rows };
}

/** A backup's tables under their current names; a backup made after 0025 comes back untouched. */
export function upgradeBackupTables<T extends TableDumpLike>(tables: Record<string, T>): Record<string, TableDumpLike> {
  if (!('ebooks' in tables)) return tables;
  const out: Record<string, TableDumpLike> = {};
  for (const [name, dump] of Object.entries(tables)) {
    const columns = dump.columns.map((c) => (c === 'ebook_num' ? 'materials_num' : c));
    out[TABLES[name] ?? name] = { columns, rows: dump.rows };
  }
  if (out.episode_materials) {
    out.episode_materials = mapJson(
      mapJson(out.episode_materials, 'extras_on', knownExtras),
      'extras_cards',
      upgradeExtrasCards,
    );
  }
  if (out.episodes) {
    const eps = out.episodes;
    const numAt = eps.columns.indexOf('num');
    const titleAt = eps.columns.indexOf('title');
    const titles = new Map(eps.rows.map((r) => [Number(r[numAt]), String(r[titleAt] ?? '')]));
    out.episodes = mapJson(eps, 'done', (v, row) => {
      const num = Number(row[numAt]);
      return upgradeDone(v, num, titles.get(num + 1) ?? '');
    });
  }
  return out;
}

// ---------- Audit log (append-only: old entries keep the names they were written with) ----------

const AUDIT_NAMES: Readonly<Record<string, string>> = { ebook: 'materials', ebooks: 'materials' };
/** Current name of an audited target type or content entity. */
export const upgradeAuditName = (name: string): string => AUDIT_NAMES[name] ?? name;
/** Current name of a content action ("content.ebooks.update" → "content.materials.update"). */
export const upgradeAuditAction = (action: string): string =>
  action.replace(/^content\.ebooks\./, 'content.materials.');

// ---------- API ----------

/** Episode test writes queued offline (or sent by a tab still open) under the old path. */
export const upgradeApiPath = (pathname: string): string =>
  pathname.replace(/^\/api\/ebooks\/(\d+\/test\/(?:answers|submit))$/, '/api/materials/$1');
