-- Run after the prototype's content rows: every episode owns its materials (test and extras) and its own
-- Extra. The prototype shares one record between two episodes; migration 0009 split the live data the
-- same way. Safe to repeat: episodes that already own theirs are left alone.
UPDATE episode_materials SET test_required_episodes=(SELECT json_group_array(num) FROM episodes WHERE materials_num=episode_materials.num)
WHERE test_required_episodes='[]' AND (SELECT COUNT(*) FROM episodes WHERE materials_num=episode_materials.num)>1;

CREATE TABLE _episode_split AS
SELECT e.num AS ep, e.materials_num AS old_num,
  (SELECT COALESCE(MAX(num),0) FROM episode_materials) + ROW_NUMBER() OVER (ORDER BY e.num) AS new_num
FROM episodes e WHERE e.materials_num IS NULL OR NOT EXISTS(SELECT 1 FROM episode_materials b WHERE b.num=e.materials_num)
  OR e.num <> (SELECT MIN(p.num) FROM episodes p WHERE p.materials_num=e.materials_num);

INSERT INTO episode_materials(num,five,lead,chat,extras_cards,extras_on,pass_score,updated_at,test_enabled,test_required_episodes,test_min_completed)
SELECT m.new_num,COALESCE(b.five,'[]'),COALESCE(b.lead,'[]'),COALESCE(b.chat,'[]'),
  COALESCE(b.extras_cards,'[]'),COALESCE(b.extras_on,'["five","lead","out"]'),COALESCE(b.pass_score,0),e.updated_at,
  COALESCE(b.test_enabled,1),COALESCE(b.test_required_episodes,'[]'),b.test_min_completed
FROM _episode_split m JOIN episodes e ON e.num=m.ep LEFT JOIN episode_materials b ON b.num=m.old_num;

INSERT INTO episode_test_questions(id,materials_num,part_idx,part_title,n,q,rev,ep_num,step,opts,answer_idx,accept,show,audio)
SELECT 'episode-'||m.ep||'-'||t.id,m.new_num,t.part_idx,t.part_title,t.n,t.q,t.rev,t.ep_num,t.step,
  t.opts,t.answer_idx,t.accept,t.show,t.audio
FROM _episode_split m JOIN episode_test_questions t ON t.materials_num=m.old_num;

INSERT INTO episode_test_results(user_id,materials_num,score,passed,submitted_at)
SELECT u.user_id,m.new_num,u.score,u.passed,u.submitted_at FROM _episode_split m JOIN episode_test_results u ON u.materials_num=m.old_num;
INSERT INTO episode_test_answers(user_id,question_id,choice_idx,text_value,correct,updated_at)
SELECT a.user_id,'episode-'||m.ep||'-'||a.question_id,a.choice_idx,a.text_value,a.correct,a.updated_at
FROM _episode_split m JOIN episode_test_questions t ON t.materials_num=m.old_num
JOIN episode_test_answers a ON a.question_id=t.id;

UPDATE episodes SET materials_num=(SELECT new_num FROM _episode_split WHERE ep=episodes.num)
WHERE num IN(SELECT ep FROM _episode_split);
DROP TABLE _episode_split;

-- Unconfigured extras stay in draft: staff can fill or replace them inside the episode.
INSERT OR IGNORE INTO extras(id,title,format,genres,themes,cast_list,lines,vocab,sort,status)
SELECT 'episode-'||num||'-extra', 'Extra · '||title,'series','[]','[]','[]','[]','[]',num,'draft' FROM episodes;
UPDATE episodes SET extra_id='episode-'||num||'-extra' WHERE extra_id IS NULL;
