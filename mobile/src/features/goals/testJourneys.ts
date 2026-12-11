// Test helper (not app code): journeys as the first Study Coach saved them (C9, C11). The
// coach that created them was removed in P6, but goals saved that way still run (adaptive
// pacing, the daily refresh, Today), so their tests build them here the same way.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import type { StudyScope } from '@/features/study/studyScope';

import type { AdaptiveForecast } from './adaptivePlan';
import type { DayKey } from './goalPlan';
import { cardsOf, countsForGoal } from './goalService';
import { wordsStartedBy } from './journey';
import { forecastAdaptiveGoal } from './workloadService';

export type SavedJourney = {
  /** Every word of the places when it was planned: the journey's fixed set. */
  words: string[];
  /** Step 1: the learner's day, and about how many words were started by then. */
  milestoneOn: DayKey;
  milestoneWords: number;
  /** Step 2: the estimated day every word is introduced (the saved estimate), or null. */
  finishOn: DayKey | null;
  forecast: AdaptiveForecast;
};

/** A two-step journey at `minutesPerDay` (null: no words). */
export function journeyAsSaved(
  db: Db,
  language: LearningLanguage,
  goal: { scopes: StudyScope[]; milestoneOn: DayKey; minutesPerDay: number },
  now: Date,
): SavedJourney | null {
  const words = cardsOf(db, language, goal.scopes).map((row) => row.card.id);
  if (words.length === 0) return null;
  const shape = { scopes: goal.scopes, words, minutesPerDay: goal.minutesPerDay };
  const forecast = forecastAdaptiveGoal(db, language, shape, now);
  const counts = countsForGoal(db, language, shape, now);
  return {
    words,
    milestoneOn: goal.milestoneOn,
    milestoneWords: wordsStartedBy(
      forecast.days.map((d) => ({ day: d.day, newCards: d.newWords })),
      goal.milestoneOn,
      counts.total - counts.notStarted,
    ),
    finishOn: forecast.allStartedOn,
    forecast,
  };
}

/** "At my own pace" as the first coach saved it: every word, no chosen day (null: no words). */
export function ownPaceAsSaved(
  db: Db,
  language: LearningLanguage,
  goal: { scopes: StudyScope[]; minutesPerDay: number },
  now: Date,
): Omit<SavedJourney, 'milestoneOn' | 'milestoneWords'> | null {
  const words = cardsOf(db, language, goal.scopes).map((row) => row.card.id);
  if (words.length === 0) return null;
  const forecast = forecastAdaptiveGoal(
    db,
    language,
    { scopes: goal.scopes, words, minutesPerDay: goal.minutesPerDay },
    now,
  );
  return { words, finishOn: forecast.allStartedOn, forecast };
}
