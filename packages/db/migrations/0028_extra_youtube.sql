-- 0028_extra_youtube.sql (spec 05 "Extra video from YouTube")
-- PROD: an Extra may play a YouTube video instead of its still scene. `scene_youtube` is the 11-character
-- video id; the still image (scene_media) stays as the fallback picture. `lines_video` is the YouTube id
-- the timed lines (lines[].t / lines[].end, seconds) were generated from: when the link changes the times
-- stop shipping until staff confirm or regenerate them. NULL = the lines carry no times, or were timed by
-- hand for whatever video the Extra has.

ALTER TABLE extras ADD COLUMN scene_youtube TEXT CHECK(scene_youtube IS NULL OR length(scene_youtube) = 11);
ALTER TABLE extras ADD COLUMN lines_video TEXT;
