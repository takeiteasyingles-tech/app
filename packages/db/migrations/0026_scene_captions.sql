-- 0026_scene_captions.sql (spec 05 "Scene captions")
-- PROD: bilingual captions of the YouTube scene in Take a Look, shown in a band under the video.
-- `scene_captions` is a JSON array of {t, end, en, pt} (seconds). `scene_captions_video` is the YouTube
-- id they were generated from: when the scene's link changes they stop shipping until staff confirm or
-- regenerate them. NULL = typed by hand for whatever video the scene has.

ALTER TABLE episodes ADD COLUMN scene_captions TEXT NOT NULL DEFAULT '[]';
ALTER TABLE episodes ADD COLUMN scene_captions_video TEXT;
