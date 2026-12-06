// Study reminders (Phase 7B P8): plans them from the goal and its forecast, then hands them to
// the phone's notifications. Only when the learner allowed notifications; never asks here.
import type { TFunction } from 'i18next';

import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { INBOX_PARAM } from '@/features/study/studyLinks';
import {
  getNotificationPermission,
  replaceScheduled,
  type ScheduledNotice,
} from '@/lib/notifications';

import { getGoalProgress } from './goalService';
import { planReminders, REMINDER_ID_PREFIX, type PlannedReminder } from './reminders';
import { forecastSavedGoal } from './workloadService';

/** The reminders the goal needs from now (nothing scheduled). */
export function getPlannedReminders(
  db: Db,
  language: LearningLanguage,
  now: Date,
): PlannedReminder[] {
  const progress = getGoalProgress(db, language, now);
  if (!progress || progress.placesGone) return [];
  const { goal } = progress;
  return planReminders({
    now,
    active: goal.status === 'active',
    deadline: goal.deadline,
    times: goal.reminderTimes,
    forecast: forecastSavedGoal(db, language, goal, now),
  });
}

/** Where a reminder's tap goes: the goal's place (several places: all cards). */
function studyUrl(db: Db, language: LearningLanguage, now: Date): string {
  const places = getGoalProgress(db, language, now)?.places.filter((p) => !p.missing) ?? [];
  const scope = places.length === 1 ? places[0].scope : { kind: 'library' as const };
  if (scope.kind === 'library') return '/study/session';
  return `/study/session?folder=${encodeURIComponent(scope.folderId ?? INBOX_PARAM)}`;
}

/**
 * Schedules the goal's reminders, replacing the ones scheduled before (none without
 * permission or without a goal that needs them). Safe to call often.
 */
export async function syncReminders(db: Db, language: LearningLanguage, t: TFunction, now: Date) {
  const allowed = (await getNotificationPermission()) === 'granted';
  const planned = allowed ? getPlannedReminders(db, language, now) : [];
  const url = planned.length > 0 ? studyUrl(db, language, now) : '/';
  const notices: ScheduledNotice[] = planned.map((r) => ({
    id: r.id,
    at: r.at,
    url,
    title: t('goals.reminderTitle'),
    body:
      r.newCards > 0
        ? t('goals.reminderBody', { count: r.newCards, reviews: r.reviews, minutes: r.minutes })
        : t('goals.reminderReviews', { count: r.reviews, minutes: r.minutes }),
  }));
  await replaceScheduled(REMINDER_ID_PREFIX, notices);
}

/**
 * Development only: today's goal reminder (or a plain one) in 10 seconds, to try the
 * notification and its tap on a phone. Its own id, so the next sync does not remove it.
 */
export async function sendTestReminder(
  db: Db,
  language: LearningLanguage,
  t: TFunction,
  now: Date,
) {
  const [next] = getPlannedReminders(db, language, now);
  await replaceScheduled('dev-test-reminder', [
    {
      id: 'dev-test-reminder',
      at: new Date(now.getTime() + 10_000),
      url: next ? studyUrl(db, language, now) : '/',
      title: t('goals.reminderTitle'),
      body: next
        ? next.newCards > 0
          ? t('goals.reminderBody', {
              count: next.newCards,
              reviews: next.reviews,
              minutes: next.minutes,
            })
          : t('goals.reminderReviews', { count: next.reviews, minutes: next.minutes })
        : 'DEV: no goal reminder planned',
    },
  ]);
}
