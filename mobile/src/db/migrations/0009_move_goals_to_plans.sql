-- Moves a study goal saved by Task 7B.1 (JSON in app_settings, key study_goal_<language>)
-- into study_plans / study_plan_targets, then removes the old key. Values that are not valid
-- JSON or not a usable goal are dropped (they already read as "no goal"), so this never fails.
INSERT INTO `study_plans` (`id`, `language`, `status`, `deadline`, `started_on`, `created_at`, `updated_at`)
SELECT
  lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' ||
    substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
  substr(`key`, length('study_goal_') + 1),
  'active',
  json_extract(`value`, '$.deadline'),
  json_extract(`value`, '$.startedOn'),
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM `app_settings`
WHERE `key` IN ('study_goal_ja', 'study_goal_en')
  AND json_valid(`value`)
  AND json_type(`value`, '$.deadline') = 'text'
  AND json_type(`value`, '$.startedOn') = 'text'
  AND json_extract(`value`, '$.deadline') GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
  AND json_extract(`value`, '$.startedOn') GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
  AND (
    json_extract(`value`, '$.scope.kind') = 'library'
    OR (json_extract(`value`, '$.scope.kind') = 'folder' AND json_type(`value`, '$.scope.folderId') IN ('null', 'text'))
  );
--> statement-breakpoint
INSERT INTO `study_plan_targets` (`id`, `plan_id`, `kind`, `folder_id`, `created_at`, `updated_at`)
SELECT
  lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' ||
    substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
  p.`id`,
  CASE
    WHEN json_extract(s.`value`, '$.scope.kind') = 'library' THEN 'library'
    WHEN json_type(s.`value`, '$.scope.folderId') = 'null' THEN 'inbox'
    ELSE 'folder'
  END,
  CASE
    WHEN json_extract(s.`value`, '$.scope.kind') = 'folder' THEN json_extract(s.`value`, '$.scope.folderId')
  END,
  p.`created_at`,
  p.`updated_at`
FROM `study_plans` p
JOIN `app_settings` s ON s.`key` = 'study_goal_' || p.`language`;
--> statement-breakpoint
DELETE FROM `app_settings` WHERE `key` IN ('study_goal_ja', 'study_goal_en');
