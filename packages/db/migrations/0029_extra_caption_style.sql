-- 0029_extra_caption_style.sql (spec 05 "Extra video from YouTube")
-- PROD: the look of an Extra's captions over its YouTube video, as episodes have since 0027
-- (CaptionStyle JSON). NULL = the app's default look.

ALTER TABLE extras ADD COLUMN caption_style TEXT;
