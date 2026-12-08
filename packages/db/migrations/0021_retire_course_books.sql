-- Retire course reading materials while retaining episode tests, Extras, and PDF certificates.
-- ebooks is still the legacy table behind episode tests and optional Extras.
UPDATE ebooks SET
  title = '',
  eps_label = NULL,
  scope = NULL,
  real = '[]',
  pdf_media = NULL,
  extras_on = COALESCE((
    SELECT json_group_array(value) FROM json_each(ebooks.extras_on) WHERE value <> 'real'
  ), '[]'),
  extras_cards = COALESCE((
    SELECT json_group_array(json(value)) FROM json_each(ebooks.extras_cards)
    WHERE COALESCE(json_extract(value, '$.go'), '') NOT LIKE '%/real'
  ), '[]');

DELETE FROM content_blobs WHERE key = 'ebook_teasers';
