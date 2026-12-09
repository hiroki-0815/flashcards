// Deadline top-up (Phase 7B P5): which goal cards today's study brings forward. Reads only.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { getDesiredRetention } from '@/features/settings/settingsService';
import { startOfLocalDay } from '@/features/study/queue';

import { daysBetween, fromDayKey, toDayKey } from './goalPlan';
import { listAnswersSince, listStartedProgress } from './goalRepository';
import { getGoal, goalCards } from './goalService';
import { pickTopUps, TOP_UP_DAYS } from './topUp';
import { forecastWorkload } from './workload';
import { workloadInput } from './workloadService';

/** Ids of the active goal's cards to study early today (empty outside its last days). */
export function getTopUpCardIds(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): string[] {
  const goal = getGoal(db, language);
  // An adaptive goal has no deadline to bring reviews forward for. A goal saved with its checked
  // rule runs exactly what was simulated, which has no reviews brought forward.
  if (goal?.status !== 'active' || goal.deadline === null || goal.newWords !== null) return [];
  const { deadline } = goal;
  const daysLeft = daysBetween(toDayKey(now), deadline) + 1;
  if (daysLeft < 1 || daysLeft > TOP_UP_DAYS) return [];

  const goalIds = new Set(goalCards(db, language, goal).map((row) => row.card.id));
  const cards = listStartedProgress(db, language)
    .filter((row) => goalIds.has(row.cardId))
    .map(({ cardId, updatedAt: _updatedAt, ...progress }) => ({ id: cardId, progress }));

  // Brought forward today = answered today although not due until after the deadline.
  const endOfDeadline = fromDayKey(deadline)!;
  endOfDeadline.setDate(endOfDeadline.getDate() + 1);
  const answeredToday = listAnswersSince(db, language, startOfLocalDay(now));
  const doneToday = new Set(
    answeredToday
      .filter((a) => goalIds.has(a.cardId) && a.dueBefore >= endOfDeadline)
      .map((a) => a.cardId),
  ).size;

  // Within the learner's minutes: what's left today after answers given and work still due.
  let budget: number | null = null;
  if (goal.minutesPerDay !== null) {
    const input = workloadInput(db, language, { ...goal, deadline }, now);
    const forecast = forecastWorkload(input);
    const stillDue = (forecast.days[0]?.answers ?? 0) + forecast.overdue.answers;
    const capacity = (goal.minutesPerDay * 60) / input.pace.secondsPerAnswer;
    budget = Math.max(0, Math.floor(capacity - answeredToday.length - stillDue));
  }

  return pickTopUps({
    now,
    deadline,
    retention: getDesiredRetention(db),
    cards,
    doneToday,
    budget,
  });
}
