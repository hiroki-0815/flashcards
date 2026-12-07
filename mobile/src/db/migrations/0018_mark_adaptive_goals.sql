-- Custom SQL migration file, put your code below! ---- Goals saved before 0017 were adaptive when they had a chosen day (milestone_on, a real
-- YYYY-MM-DD as the app saves it) and minutes a day: the app read them so. Mark them, so the
-- flag alone says it from now on. Nothing else changes; every other plan stays ordinary.
UPDATE `study_plans` SET `adaptive` = 1
WHERE `milestone_on` IS NOT NULL
  AND `milestone_on` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
  AND `minutes_per_day` IS NOT NULL;
