import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { STEP_NAMES } from '../src/constants';
import { ContentManifest } from '../src/content/schema';
import { testGate } from '../src/domain/testGate';
import {
  legacyContentFile,
  upgradeApiPath,
  upgradeBackupTables,
  upgradeContentFile,
  upgradeManifest,
} from '../src/legacy';

it('unlocks after the configured number of complete episodes, without counting partial or unrelated episodes', () => {
  expect(testGate([1], { '1': true, '7': true }, [1, 2, 3], 2).unlocked).toBe(false);
  expect(testGate([1], { '1': true, '2': true }, [1, 2, 3], 2)).toMatchObject({ unlocked: true, remaining: 0 });
  expect(testGate([1], { '1': true }, [], null).unlocked).toBe(true);
  expect(testGate([1], { '1': true }, [], null, false).unlocked).toBe(false);
  expect(testGate([], {}).unlocked).toBe(false);
  expect(testGate([1, 2], { '1': true }, [], null, true, [1]).unlocked).toBe(true);
  expect(testGate([1], { '1': true, '2': true }, [1, 2], 2, true, [1]).unlocked).toBe(false);
});

it('0009 splits shared rows while retaining answers and results, and creates draft extras', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA foreign_keys=ON');
    const folder = new URL('../../db/migrations/', import.meta.url);
    const files = readdirSync(folder)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    // The schema 0009 ran on (0025 renames the tables).
    for (const file of files.filter((f) => !f.startsWith('0009') && f < '0025'))
      db.exec(readFileSync(new URL(file, folder), 'utf8'));
    db.exec(`INSERT INTO users(id,email,created_at) VALUES('learner','learner@test.local',1);
      INSERT INTO seasons(n,title) VALUES(1,'Temporada');
      INSERT INTO ebooks(num,title,updated_at) VALUES(1,'Livro compartilhado',1);
      INSERT INTO episodes(num,title,season_n,ebook_num,updated_at) VALUES(1,'Primeiro',1,1,1),(2,'Segundo',1,1,1),(3,'Terceiro',1,NULL,1);
      INSERT INTO ebook_test_questions(id,ebook_num,part_idx,part_title,n,q,opts,answer_idx) VALUES('q1',1,0,'Parte',1,'Hello?','["Oi","Tchau"]',0);
      INSERT INTO user_ebooks VALUES('learner',1,123);
      INSERT INTO ebook_test_answers VALUES('learner','q1',0,NULL,1,456);
      INSERT INTO ebook_test_results VALUES('learner',1,1,1,789);`);
    const sql = readFileSync(new URL('0009_episode_materials.sql', folder), 'utf8');
    db.exec(sql);
    const eps = db.prepare('SELECT num,ebook_num,extra_id FROM episodes ORDER BY num').all();
    expect(new Set(eps.map((e) => e.ebook_num)).size).toBe(3);
    expect(
      db.prepare('SELECT test_required_episodes FROM ebooks WHERE num=?').get(eps[1]?.ebook_num as number),
    ).toMatchObject({ test_required_episodes: '[1,2]' });
    expect(
      db.prepare('SELECT downloaded_at FROM user_ebooks WHERE ebook_num=?').get(eps[1]?.ebook_num as number),
    ).toMatchObject({ downloaded_at: 123 });
    expect(
      db.prepare("SELECT correct,updated_at FROM ebook_test_answers WHERE question_id='episode-2-q1'").get(),
    ).toMatchObject({ correct: 1, updated_at: 456 });
    expect(
      db
        .prepare('SELECT passed,submitted_at FROM ebook_test_results WHERE ebook_num=?')
        .get(eps[1]?.ebook_num as number),
    ).toMatchObject({ passed: 1, submitted_at: 789 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM extras WHERE status='draft'").get()).toMatchObject({ n: 3 });
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    // Reusing the provisioning part for local seed is safe and preserves existing ownership.
    db.exec(`-- BEGIN EPISODE MATERIALS${sql.split('-- BEGIN EPISODE MATERIALS')[1]}`);
    expect(db.prepare('SELECT num,ebook_num,extra_id FROM episodes ORDER BY num').all()).toEqual(eps);
  } finally {
    db.close();
  }
});

it('0025 renames the tables, keeps learner data and points the old copy at the next episode', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA foreign_keys=ON');
    const folder = new URL('../../db/migrations/', import.meta.url);
    const files = readdirSync(folder).sort();
    const read = (f: string) => readFileSync(new URL(f, folder), 'utf8');
    for (const f of files.filter((x) => x < '0025')) db.exec(read(f));
    const cards = JSON.stringify([
      { name: 'Take Five', go: 'ebook/1/five' },
      { name: 'Take it for Real', go: 'ebook/1/real' },
      { name: 'Take It Out', desc: 'A história deste e-book.', go: '' },
    ]);
    const done = JSON.stringify({
      title: 'x',
      nextNum: 'E1',
      nextTitle: 'Extras e teste do e-book 1',
      nextSub: 'Take Five · Take it for Real · teste',
      nextNote: 'Fim.',
      cta: 'Ir para os extras do e-book 1',
      go: 'ebook/1',
    });
    db.exec(`INSERT INTO users(id,email,created_at) VALUES('l','l@test.local',1);
      INSERT INTO seasons(n,title) VALUES(1,'T');
      INSERT INTO ebooks(num,title,updated_at,extras_cards) VALUES(1,'',1,'${cards}');
      INSERT INTO episodes(num,title,season_n,ebook_num,updated_at,done) VALUES(1,'A',1,1,1,'${done}'),(2,'B',1,NULL,1,NULL);
      INSERT INTO ebook_test_questions(id,ebook_num,part_idx,part_title,n,q,opts,answer_idx) VALUES('q1',1,0,'P',1,'H','["a","b"]',0);
      INSERT INTO ebook_test_answers VALUES('l','q1',0,NULL,1,456);
      INSERT INTO ebook_test_results VALUES('l',1,1,1,789);`);
    for (const f of files.filter((x) => x >= '0025' && x < '0030')) db.exec(read(f));

    const row = db.prepare('SELECT * FROM episode_materials').get() as Record<string, string>;
    expect(JSON.parse(row.extras_on as string)).toEqual(['five', 'lead', 'out']);
    expect((JSON.parse(row.extras_cards as string) as { go: string }[]).map((c) => c.go)).toEqual(['extras/five', '']);
    expect(row.extras_cards).toContain('A história deste episódio.');
    const ep = db.prepare('SELECT materials_num, done FROM episodes WHERE num=1').get() as Record<string, unknown>;
    expect(ep.materials_num).toBe(1);
    expect(JSON.parse(ep.done as string)).toMatchObject({ nextNum: '02', nextTitle: 'B', cta: '', go: '' });
    expect(db.prepare('SELECT submitted_at FROM episode_test_results WHERE materials_num=1').get()).toMatchObject({
      submitted_at: 789,
    });
    expect(db.prepare('SELECT updated_at FROM episode_test_answers').get()).toMatchObject({ updated_at: 456 });
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE sql LIKE '%ebook%'").all()).toEqual([]);

    // A backup made before the rename, restored after it, gives the same rows.
    const tables = upgradeBackupTables({
      ebooks: {
        columns: ['num', 'title', 'extras_on', 'extras_cards'],
        rows: [[1, '', '["five","real","lead","out"]', cards]],
      },
      episodes: {
        columns: ['num', 'title', 'ebook_num', 'done'],
        rows: [
          [1, 'A', 1, done],
          [2, 'B', null, null],
        ],
      },
      ebook_test_questions: { columns: ['id', 'ebook_num'], rows: [['q1', 1]] },
    });
    expect(Object.keys(tables).sort()).toEqual(['episode_materials', 'episode_test_questions', 'episodes']);
    expect(tables.episode_materials?.rows[0]).toEqual([1, '', row.extras_on, row.extras_cards]);
    expect(tables.episodes?.columns).toContain('materials_num');
    expect(JSON.parse(tables.episodes?.rows[0]?.[3] as string)).toEqual(JSON.parse(ep.done as string));
    expect(tables.episodes?.rows[1]?.[3]).toBeNull();
  } finally {
    db.close();
  }
});

it('reads releases, files and queued writes from before 0025 in the current shape', () => {
  const old = {
    version: 'v',
    publishedAt: 1,
    files: { catalog: 'catalog.json', episodes: [1], ebooks: [1], extras: [] },
  };
  expect(ContentManifest.parse(upgradeManifest(old)).files.materials).toEqual([1]);
  const now = upgradeManifest(old);
  expect(upgradeManifest(now)).toEqual(now);

  expect(legacyContentFile('materials/7.json')).toBe('ebook/7.json');
  expect(legacyContentFile('ep/7.json')).toBeNull();

  const cat = JSON.stringify({ ebooks: [{ num: 1 }], episodes: [{ num: 1, ebook: 4, extras: ['five', 'real'] }] });
  expect(JSON.parse(upgradeContentFile('catalog.json', cat))).toEqual({
    episodes: [{ num: 1, materials: 4, extras: ['five'] }],
  });
  const ep = JSON.stringify({
    num: 1,
    ebook: 4,
    ebookTitle: 'T',
    done: { nextTitle: 'E-book 1', cta: 'x', go: 'ebook/1' },
  });
  expect(JSON.parse(upgradeContentFile('ep/1.json', ep))).toEqual({
    num: 1,
    materials: 4,
    done: { nextNum: '02', nextTitle: 'Episódio 2', cta: '', go: '' },
  });
  expect(upgradeContentFile('extra/a.json', '{"a":1}')).toBe('{"a":1}');

  expect(upgradeApiPath('/api/ebooks/3/test/submit')).toBe('/api/materials/3/test/submit');
  expect(upgradeApiPath('/api/ebooks/3/download')).toBe('/api/ebooks/3/download');
});

it('0030 gives the steps, extras and copy their new names; an older backup restores to the same', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const folder = new URL('../../db/migrations/', import.meta.url);
    const files = readdirSync(folder).sort();
    const read = (f: string) => readFileSync(new URL(f, folder), 'utf8');
    for (const f of files.filter((x) => x < '0030')) db.exec(read(f));
    const cards = JSON.stringify([
      { name: 'Take Five', pt: 'dê uma pausa', desc: 'Páginas.', meta: '5 páginas', go: 'extras/five' },
      { name: 'Take the Lead', pt: 'assuma o comando', desc: 'Conversa.', meta: '~4 min', go: 'extras/lead' },
      { name: 'Take It Out', pt: 'saia por aí', desc: 'Em produção.', meta: 'Em produção', go: '' },
    ]);
    const done = '{"title":"x","nextNote":"Depois: Take Five, Take the Lead e o Take the episode test."}';
    const old = ['In this episode', 'Take the Mic', 'Take a Look', 'Take It In', 'Take the Mic'].concat([
      'Take a Lesson',
      'Take Away',
      'Take Action',
      'Take the Mic',
      'Take the Test',
    ]);
    db.exec('DELETE FROM steps');
    old.forEach((name, i) => {
      db.prepare('INSERT INTO steps(n,name,pt) VALUES(?,?,?)').run(i + 1, name, 'antes');
    });
    db.exec(`INSERT INTO seasons(n,title) VALUES(1,'T');
      INSERT INTO episode_materials(num,updated_at,extras_cards) VALUES(1,1,'${cards}');
      INSERT INTO episodes(num,title,season_n,materials_num,updated_at,done) VALUES(1,'Take It Easy',1,1,1,'${done}');
      INSERT INTO episode_test_questions(id,materials_num,part_idx,part_title,n,q,rev,accept) VALUES('q',1,0,'P',1,'H','Lição 1 · Take Away','["a"]');`);
    const dump = (t: string) => {
      const columns = (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
      const rows = (db.prepare(`SELECT * FROM ${t}`).all() as Record<string, unknown>[]).map((r) =>
        columns.map((c) => r[c]),
      );
      return { columns, rows };
    };
    const all = () =>
      Object.fromEntries(['steps', 'episode_materials', 'episodes', 'episode_test_questions'].map((t) => [t, dump(t)]));
    const before = all();
    for (const f of files.filter((x) => x.startsWith('0030'))) db.exec(read(f));
    const after = all();

    expect(db.prepare('SELECT name, pt FROM steps ORDER BY n').all()).toEqual(STEP_NAMES);
    const row = db.prepare('SELECT extras_cards FROM episode_materials').get() as { extras_cards: string };
    expect((JSON.parse(row.extras_cards) as { name: string }[]).map((c) => c.name)).toEqual(['Culture', 'Mic', 'FLIX']);
    expect(row.extras_cards).not.toContain('Em produção');
    expect(db.prepare('SELECT title, done FROM episodes').get()).toEqual({
      title: 'Take It Easy',
      done: '{"title":"x","nextNote":"Depois: Culture, Mic e o Check Point."}',
    });
    expect(db.prepare('SELECT rev FROM episode_test_questions').get()).toEqual({ rev: 'Lição 1 · Takeaways' });
    expect(upgradeBackupTables(before)).toEqual(after);
    expect(upgradeBackupTables(after)).toBe(after);
  } finally {
    db.close();
  }
});
