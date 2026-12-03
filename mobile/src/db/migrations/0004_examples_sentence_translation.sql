-- Task 2B.1: example sentences get neutral names, so the same card shape works for
-- learners of Japanese and of English. {ja, en} -> {sentence, translation}, order kept.
-- Content only: updated_at is left alone (this is not a user edit).
-- Needs SQLite >= 3.44 for ORDER BY inside json_group_array (iOS Expo SQLite ships 3.53).
UPDATE `cards`
SET `examples` = (
  SELECT json_group_array(
    json_object(
      'sentence', coalesce(json_extract(e.value, '$.ja'), ''),
      'translation', coalesce(json_extract(e.value, '$.en'), '')
    ) ORDER BY e.key
  )
  FROM json_each(`cards`.`examples`) AS e
)
WHERE json_valid(`examples`) AND json_array_length(`examples`) > 0;
