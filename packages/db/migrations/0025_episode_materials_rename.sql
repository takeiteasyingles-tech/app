-- 0025_episode_materials_rename.sql (spec 05 "Episode materials")
-- The e-book left the course (0013, 0021), but its tables still held each episode's Take the Test and
-- Take Some Extras under the old name. They are renamed to what they are; learner answers and results
-- stay in place. What only described the book goes: its title, label, scope, PDF, "book x street"
-- cards (all blanked by 0021) and the learners' download marks.

ALTER TABLE ebooks RENAME TO episode_materials;
ALTER TABLE ebook_test_questions RENAME TO episode_test_questions;
ALTER TABLE ebook_test_answers RENAME TO episode_test_answers;
ALTER TABLE ebook_test_results RENAME TO episode_test_results;
ALTER TABLE episodes RENAME COLUMN ebook_num TO materials_num;
ALTER TABLE episode_test_questions RENAME COLUMN ebook_num TO materials_num;
ALTER TABLE episode_test_results RENAME COLUMN ebook_num TO materials_num;

DROP TABLE user_ebooks;
ALTER TABLE episode_materials DROP COLUMN title;
ALTER TABLE episode_materials DROP COLUMN eps_label;
ALTER TABLE episode_materials DROP COLUMN scope;
ALTER TABLE episode_materials DROP COLUMN real;
ALTER TABLE episode_materials DROP COLUMN pdf_media;

-- The column default of extras_on still listed the retired "real" extra, and SQLite cannot change a
-- default in place: the column is rebuilt.
ALTER TABLE episode_materials ADD COLUMN extras_shown TEXT NOT NULL DEFAULT '["five","lead","out"]';
UPDATE episode_materials SET extras_shown = COALESCE((
    SELECT json_group_array(value) FROM json_each(episode_materials.extras_on) WHERE value <> 'real'
  ), '[]');
ALTER TABLE episode_materials DROP COLUMN extras_on;
ALTER TABLE episode_materials RENAME COLUMN extras_shown TO extras_on;

-- Extras cards: the retired route "ebook/1/five" becomes "extras/five".
UPDATE episode_materials SET
  extras_cards = COALESCE((
    SELECT json_group_array(json(CASE
      WHEN json_extract(value, '$.go') LIKE 'ebook/%/five' THEN json_set(value, '$.go', 'extras/five')
      WHEN json_extract(value, '$.go') LIKE 'ebook/%/lead' THEN json_set(value, '$.go', 'extras/lead')
      ELSE value END))
    FROM json_each(episode_materials.extras_cards)
    WHERE COALESCE(json_extract(value, '$.go'), '') NOT LIKE '%/real'
  ), '[]');
UPDATE episode_materials SET extras_cards = replace(extras_cards, 'deste e-book', 'deste episódio');

-- "A seguir" on the episode's end: a card that led to the book's page now leads to the next episode
-- (no text and no route = the button names the next published episode by itself).
UPDATE episodes SET done = json_set(done,
  '$.nextNum', printf('%02d', num + 1),
  '$.nextTitle', COALESCE((SELECT n.title FROM episodes n WHERE n.num = episodes.num + 1), ''),
  '$.cta', '', '$.go', '')
WHERE done IS NOT NULL AND (json_extract(done, '$.go') LIKE 'ebook%' OR json_extract(done, '$.nextTitle') LIKE '%e-book%');
UPDATE episodes SET done = json_set(done, '$.nextSub', 'Próximo episódio')
WHERE done IS NOT NULL AND (json_extract(done, '$.nextSub') LIKE '%e-book%' OR json_extract(done, '$.nextSub') LIKE '%Take it for Real%');
UPDATE episodes SET done = json_set(done, '$.nextNote', '')
WHERE done IS NOT NULL AND json_extract(done, '$.nextNote') LIKE '%e-book%';
UPDATE episodes SET done = json_set(done, '$.cta', '')
WHERE done IS NOT NULL AND json_extract(done, '$.cta') LIKE '%e-book%';
UPDATE episodes SET done = replace(done, ', Take it for Real', '') WHERE done LIKE '%, Take it for Real%';

-- A note under one dialogue line of episode 2.
UPDATE episodes SET dialog = replace(dialog,
  'Gancho do e-book. News, tell them e after lunch são ensinados no E-book 2.',
  'Gancho da história. News, tell them e after lunch são ensinados nos próximos episódios.')
WHERE dialog LIKE '%Gancho do e-book.%';
