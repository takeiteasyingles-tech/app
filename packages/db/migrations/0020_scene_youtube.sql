-- 0020_scene_youtube.sql (spec 05 "Scene video from YouTube")
-- Take a Look's scene video may be a YouTube video instead of an uploaded file: the admin takes a
-- link (watch?v=, youtu.be/, /shorts/, /embed/) and stores only the 11-character video id here. The
-- app plays it in a youtube-nocookie.com iframe. An episode has either scene_media or scene_youtube,
-- never both (admin check). No R2 object and no media row stand behind it.

ALTER TABLE episodes ADD COLUMN scene_youtube TEXT CHECK(scene_youtube IS NULL OR length(scene_youtube) = 11);
