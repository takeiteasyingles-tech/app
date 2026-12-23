-- 0030_step_names.sql (spec 05 "Step names")
-- The steps and the extras get their new names and subtitles (owner's sheet, 2026-12): Intro, Music, Scene,
-- Script, Speak Up, Insights, Takeaways, Hands on, Sing-Along, Check Point; Culture, Mic, FLIX. Step numbers
-- and progress do not change. Copy that named a step by its old name (review hints, notes, the learners'
-- card labels, prompts) follows. Republish the content afterwards so catalog.json and the episode files
-- carry the new names. The same names are in @tie/shared (constants STEP_NAMES, legacy.ts).

UPDATE steps SET name = 'Intro', pt = 'Conheça o episódio' WHERE n = 1;
UPDATE steps SET name = 'Music', pt = 'Música do episódio' WHERE n = 2;
UPDATE steps SET name = 'Scene', pt = 'Cena do episódio' WHERE n = 3;
UPDATE steps SET name = 'Script', pt = 'Diálogo bilíngue' WHERE n = 4;
UPDATE steps SET name = 'Speak Up', pt = 'Frases-chave' WHERE n = 5;
UPDATE steps SET name = 'Insights', pt = 'Tópicos para aprender' WHERE n = 6;
UPDATE steps SET name = 'Takeaways', pt = 'Leve com você' WHERE n = 7;
UPDATE steps SET name = 'Hands on', pt = 'Exercícios' WHERE n = 8;
UPDATE steps SET name = 'Sing-Along', pt = 'Cante a canção' WHERE n = 9;
UPDATE steps SET name = 'Check Point', pt = 'Verifique o que aprendeu' WHERE n = 10;

-- Extras cards: which one a card is comes from its route (no route = FLIX, which now opens FLIX).
UPDATE episode_materials SET extras_cards = COALESCE((
    SELECT json_group_array(json(CASE COALESCE(json_extract(value, '$.go'), '')
      WHEN 'extras/five' THEN json_set(value, '$.name', 'Culture', '$.pt', 'Cultura para facilitar o uso do idioma')
      WHEN 'extras/lead' THEN json_set(value, '$.name', 'Mic', '$.pt', 'Conversa com o personagem')
      WHEN '' THEN json_set(value, '$.name', 'FLIX', '$.pt', 'Histórias extras em desenho animado',
        '$.desc', CASE WHEN json_extract(value, '$.desc') LIKE '%em produção%'
          THEN 'Escolha uma história e assista em inglês, no seu nível.' ELSE COALESCE(json_extract(value, '$.desc'), '') END,
        '$.meta', CASE WHEN json_extract(value, '$.meta') LIKE '%em produção%'
          THEN '' ELSE COALESCE(json_extract(value, '$.meta'), '') END)
      ELSE value END))
    FROM json_each(episode_materials.extras_cards)
  ), '[]');

-- Old names inside the copy.
UPDATE episodes SET synopsis = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(synopsis, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE synopsis GLOB '*Take [atASFI]*';
UPDATE episodes SET dialog_sub = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(dialog_sub, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE dialog_sub GLOB '*Take [atASFI]*';
UPDATE episodes SET dialog = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(dialog, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE dialog GLOB '*Take [atASFI]*';
UPDATE episodes SET lesson = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lesson, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE lesson GLOB '*Take [atASFI]*';
UPDATE episodes SET pron = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(pron, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE pron GLOB '*Take [atASFI]*';
UPDATE episodes SET away_exp = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(away_exp, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE away_exp GLOB '*Take [atASFI]*';
UPDATE episodes SET away_words = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(away_words, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE away_words GLOB '*Take [atASFI]*';
UPDATE episodes SET done = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(done, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE done GLOB '*Take [atASFI]*';
UPDATE mic_phrases SET tip = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(tip, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE tip GLOB '*Take [atASFI]*';
UPDATE exercises SET intro = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(intro, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE intro GLOB '*Take [atASFI]*';
UPDATE episode_materials SET five = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(five, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE five GLOB '*Take [atASFI]*';
UPDATE episode_materials SET lead = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lead, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE lead GLOB '*Take [atASFI]*';
UPDATE episode_materials SET chat = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(chat, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE chat GLOB '*Take [atASFI]*';
UPDATE episode_materials SET extras_cards = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(extras_cards, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE extras_cards GLOB '*Take [atASFI]*';
UPDATE episode_test_questions SET rev = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(rev, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE rev GLOB '*Take [atASFI]*';
UPDATE season_test_questions SET rev = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(rev, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE rev GLOB '*Take [atASFI]*';
UPDATE content_blobs SET json = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(json, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE json GLOB '*Take [atASFI]*';
UPDATE ai_prompts SET template = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(template, 'Take the episode test', 'Check Point'), 'Take the Test', 'Check Point'), 'Take a Look', 'Scene'), 'Take It In', 'Script'), 'Take a Lesson', 'Insights'), 'Take Away', 'Takeaways'), 'Take Action', 'Hands on'), 'Take the Mic', 'Speak Up'), 'Take Some Extras', 'Extras'), 'Take Five', 'Culture'), 'Take the Lead', 'Mic'), 'Take It Out', 'FLIX')
  WHERE template GLOB '*Take [atASFI]*';
UPDATE srs_cards SET scene = replace(replace(scene, 'Take a Look', 'Scene'), 'Take Away', 'Takeaways')
  WHERE scene GLOB 'Ep. *Take *';
