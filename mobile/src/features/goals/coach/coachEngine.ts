// Study Coach (C3): the coach's numbers, from the planning engine (counts, FSRS due dates, the
// workload forecast and fit check). Reads only; saves nothing. One engine per conversation:
// the forecast for a set of answers is worked out once and reused (the fit check is the slow
// part).
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { getFolderTree } from '@/features/library/folderService';
import { getDesiredRetention } from '@/features/settings/settingsService';
import type { StudyScope } from '@/features/study/studyScope';

import { DEADLINE_PRESETS } from '../goalChoices';
import { addDays, daysBetween, fromDayKey, toDayKey, type DayKey } from '../goalPlan';
import { cardsOf, countsFor } from '../goalService';
import { planJourney } from '../journeyService';
import { previewAdaptive, previewGoal, type GoalPreview } from '../workloadService';
import { draftScopes, goalPlaces, type GoalPlaceInput } from './coachPlaces';
import type { CoachAnswers, CoachFacts, CoachJourney, PlanFacts } from './coachState';

/** A place the coach offers, with what makes it relevant (cards not started yet). */
export type PlaceOption = GoalPlaceInput & { notStarted: number };

/** The plan card's data: the engine's preview plus totals over the days. */
export type CoachPlan = {
  preview: GoalPreview;
  days: number;
  totalNew: number;
  totalReviews: number;
  /** Days at the end without new cards (review only). */
  reviewOnlyDays: number;
  /** Words in the goal. */
  words: number;
  /**
   * A journey (the learner chose it): step 1 on the chosen day, then the estimate of when every
   * word is introduced (null: none yet).
   */
  journey: { milestoneOn: DayKey; milestoneWords: number; finishOn: DayKey | null } | null;
};

export type CoachEngine = {
  today: DayKey;
  /** Every place with cards: all cards, the Inbox, folders (paths), with counts. */
  places: PlaceOption[];
  factsOf: (answers: CoachAnswers) => CoachFacts;
  planOf: (answers: CoachAnswers) => CoachPlan | null;
};

export function createCoachEngine(
  db: Db,
  language: LearningLanguage,
  now: Date,
  names: { allCards: string; inbox: string; separator: string },
): CoachEngine {
  const today = toDayKey(now);
  // Reviews due before tomorrow's local midnight are due today.
  const startOfTomorrow = fromDayKey(addDays(today, 1))!;
  const inboxCount = countsFor(db, language, [{ kind: 'folder', folderId: null }], now).total;
  const all = goalPlaces({
    allCardsName: names.allCards,
    inboxName: names.inbox,
    inboxCount,
    folders: getFolderTree(db, language),
  });
  const notStartedOf = (id: string) => countsFor(db, language, draftScopes([id]), now).notStarted;
  const places: PlaceOption[] = all
    .filter((p) => p.cards > 0)
    .map((p) => ({ ...p, notStarted: notStartedOf(p.id) }));
  const nameOf = new Map(all.map((p) => [p.id, p.name]));

  const dueToday = (scopes: StudyScope[]) =>
    cardsOf(db, language, scopes).filter((row) => row.state !== 0 && row.due < startOfTomorrow)
      .length;

  const previews = new Map<string, GoalPreview>();
  const previewOf = (answers: CoachAnswers): GoalPreview | null => {
    if (!answers.placeIds?.length || !answers.deadline) return null;
    const minutes = answers.minutes ?? null;
    const { journey } = answers;
    const key = JSON.stringify([answers.placeIds, answers.deadline, minutes, journey ?? null]);
    let preview = previews.get(key);
    if (!preview) {
      const scopes = draftScopes(answers.placeIds);
      // A journey is the adaptive plan with its fixed words (as it will be saved).
      preview =
        journey && typeof minutes === 'number'
          ? previewAdaptive(
              db,
              language,
              { scopes, words: journey.words, minutesPerDay: minutes },
              now,
            ).preview
          : previewGoal(
              db,
              language,
              { scopes, words: null, deadline: answers.deadline, minutesPerDay: minutes },
              now,
            );
      previews.set(key, preview);
    }
    return preview;
  };

  // A journey for a goal that does not fit: worked out only then, once per answers.
  const journeys = new Map<string, CoachJourney | null>();
  const journeyOf = (placeIds: string[], deadline: DayKey, minutes: number) => {
    const key = JSON.stringify([placeIds, deadline, minutes]);
    if (!journeys.has(key)) {
      const journey = planJourney(
        db,
        language,
        { scopes: draftScopes(placeIds), milestoneOn: deadline, minutesPerDay: minutes },
        now,
      );
      journeys.set(
        key,
        journey && {
          words: journey.words,
          finishOn: journey.finishOn,
          milestoneWords: journey.milestoneWords,
        },
      );
    }
    return journeys.get(key) ?? null;
  };

  /**
   * The deadline to recommend for these places at `minutes` a day: the first of the usual
   * choices that fits, else the earliest day after them that does (the fit check's search),
   * else null (no day within a year).
   */
  const suggestions = new Map<string, DayKey | null>();
  const suggestDeadline = (placeIds: string[], minutes: number): DayKey | null => {
    const key = JSON.stringify([placeIds, minutes]);
    if (!suggestions.has(key)) {
      let suggested: DayKey | null = null;
      let last: GoalPreview | null = null;
      for (const preset of DEADLINE_PRESETS) {
        const deadline = addDays(today, preset.days - 1);
        last = previewOf({ finalCheck: false, placeIds, deadline, minutes });
        if (last?.feasibility.fits) {
          suggested = deadline;
          break;
        }
      }
      if (suggested === null && last && !last.feasibility.fits) {
        suggested = last.feasibility.earliestDeadline;
      }
      suggestions.set(key, suggested);
    }
    return suggestions.get(key) ?? null;
  };

  const library = countsFor(db, language, [{ kind: 'library' }], now);
  const libraryFacts = {
    total: library.total,
    established: library.established,
    dueToday: dueToday([{ kind: 'library' }]),
    retention: Math.round(getDesiredRetention(db) * 100),
  };

  const factsOf = (answers: CoachAnswers): CoachFacts => {
    let placeFacts: CoachFacts['places'] = null;
    if (answers.placeIds?.length) {
      const scopes = draftScopes(answers.placeIds);
      const counts = countsFor(db, language, scopes, now);
      placeFacts = {
        name: answers.placeIds.map((id) => nameOf.get(id) ?? '').join(names.separator),
        total: counts.total,
        notStarted: counts.notStarted,
        dueToday: dueToday(scopes),
      };
    }
    const preview = placeFacts && placeFacts.total > 0 ? previewOf(answers) : null;
    let plan: PlanFacts | null = null;
    if (preview && answers.deadline) {
      const fit = preview.feasibility;
      const first = preview.days[0];
      plan = {
        days: answers.journey ? preview.days.length : daysBetween(today, answers.deadline) + 1,
        dailyNew: preview.dailyNew,
        busiestMinutes: preview.busiestMinutes,
        overdueReviews: preview.overdue.reviews,
        overdueMinutes: preview.overdue.minutes,
        // A chosen journey is the adaptive plan: it keeps the minutes by design.
        fits: fit.fits,
        minutesNeeded: fit.fits ? null : fit.minutesNeeded,
        todayNew: first?.newCards ?? 0,
        todayMinutes: (first?.minutes ?? 0) + preview.overdue.minutes,
        words: preview.total,
        journey:
          !fit.fits && typeof answers.minutes === 'number'
            ? journeyOf(answers.placeIds!, answers.deadline, answers.minutes)
            : null,
        // No new word fits: reviews alone fill the time (see PlanFacts).
        reviewsFill: !fit.fits && fit.cardsThatFit === 0,
      };
    }
    const facts: CoachFacts = { library: libraryFacts, places: placeFacts, plan };
    if (
      answers.deadline === undefined &&
      placeFacts &&
      placeFacts.total > 0 &&
      typeof answers.minutes === 'number'
    ) {
      facts.suggestedDeadline = suggestDeadline(answers.placeIds!, answers.minutes);
    }
    return facts;
  };

  const planOf = (answers: CoachAnswers): CoachPlan | null => {
    const preview = previewOf(answers);
    if (!preview || !answers.deadline) return null;
    let reviewOnlyDays = 0;
    for (let i = preview.days.length - 1; i >= 0 && preview.days[i].newCards === 0; i--)
      reviewOnlyDays++;
    return {
      preview,
      days: answers.journey ? preview.days.length : daysBetween(today, answers.deadline) + 1,
      totalNew: preview.days.reduce((sum, d) => sum + d.newCards, 0),
      totalReviews: preview.days.reduce((sum, d) => sum + d.reviews, 0) + preview.overdue.reviews,
      reviewOnlyDays: reviewOnlyDays === preview.days.length ? 0 : reviewOnlyDays,
      words: preview.total,
      journey: answers.journey
        ? {
            milestoneOn: answers.deadline,
            milestoneWords: answers.journey.milestoneWords,
            finishOn: answers.journey.finishOn,
          }
        : null,
    };
  };

  return { today, places, factsOf, planOf };
}
