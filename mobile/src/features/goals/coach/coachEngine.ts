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
import { planJourney, planOwnPace } from '../journeyService';
import { previewAdaptive, previewGoal, type GoalPreview } from '../workloadService';
import { draftScopes, goalPlaces, type GoalPlaceInput } from './coachPlaces';
import {
  OWN_PACE,
  type CoachAnswers,
  type CoachFacts,
  type CoachJourney,
  type CoachOption,
  type PlanFacts,
} from './coachState';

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
  /** At its own pace: the daily time and the estimate (null: none yet). null otherwise. */
  ownPace: { minutes: number; finishOn: DayKey | null } | null;
};

export type CoachEngine = {
  today: DayKey;
  /** Every place with cards: all cards, the Inbox, folders (paths), with counts. */
  places: PlaceOption[];
  factsOf: (answers: CoachAnswers) => CoachFacts;
  planOf: (answers: CoachAnswers) => CoachPlan | null;
  /**
   * Starter plans for the chosen places (none before they are chosen): at my own pace at the
   * usual daily times (and the learner's own time), and by the suggested day for their time.
   */
  optionsOf: (answers: CoachAnswers) => CoachOption[];
};

/** The daily times starter plans are offered at (with the learner's own, if they gave one). */
export const STARTER_MINUTES = [10, 15, 20] as const;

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

  // "At my own pace": every word of the places in the adaptive plan at the minutes (as saved).
  const ownPaces = new Map<string, { preview: GoalPreview; finishOn: DayKey | null } | null>();
  const ownPaceOf = (placeIds: string[], minutes: number) => {
    const key = JSON.stringify([placeIds, minutes]);
    if (!ownPaces.has(key)) {
      const own = planOwnPace(
        db,
        language,
        { scopes: draftScopes(placeIds), minutesPerDay: minutes },
        now,
      );
      ownPaces.set(key, own && { preview: own.preview, finishOn: own.finishOn });
    }
    return ownPaces.get(key) ?? null;
  };
  /** At its own pace with a daily time: its forecast; null when not at its own pace or no time yet. */
  const ownPaceFor = (answers: CoachAnswers) =>
    answers.deadline === OWN_PACE && answers.placeIds?.length && typeof answers.minutes === 'number'
      ? ownPaceOf(answers.placeIds, answers.minutes)
      : null;

  const previews = new Map<string, GoalPreview>();
  const previewOf = (answers: CoachAnswers): GoalPreview | null => {
    if (!answers.placeIds?.length || !answers.deadline) return null;
    if (answers.deadline === OWN_PACE) return ownPaceFor(answers)?.preview ?? null;
    const deadline = answers.deadline;
    const minutes = answers.minutes ?? null;
    const { journey } = answers;
    const key = JSON.stringify([answers.placeIds, deadline, minutes, journey ?? null]);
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
              { scopes, words: null, deadline, minutesPerDay: minutes },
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
    const own = placeFacts && placeFacts.total > 0 ? ownPaceFor(answers) : null;
    if (preview && own) {
      // At its own pace: the adaptive plan keeps the minutes by design (new words wait).
      const first = preview.days[0];
      plan = {
        days: preview.days.length,
        dailyNew: preview.dailyNew,
        busiestMinutes: preview.busiestMinutes,
        overdueReviews: preview.overdue.reviews,
        overdueMinutes: preview.overdue.minutes,
        fits: true,
        minutesNeeded: null,
        todayNew: first?.newCards ?? 0,
        todayMinutes: (first?.minutes ?? 0) + preview.overdue.minutes,
        words: preview.total,
        journey: null,
        reviewsFill: false,
        ownPace: { finishOn: own.finishOn },
      };
    } else if (preview && answers.deadline && answers.deadline !== OWN_PACE) {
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
        ownPace: null,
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
    const own = ownPaceFor(answers);
    const deadline = answers.deadline === OWN_PACE ? null : answers.deadline;
    let reviewOnlyDays = 0;
    for (let i = preview.days.length - 1; i >= 0 && preview.days[i].newCards === 0; i--)
      reviewOnlyDays++;
    return {
      preview,
      days:
        answers.journey || deadline === null
          ? preview.days.length
          : daysBetween(today, deadline) + 1,
      totalNew: preview.days.reduce((sum, d) => sum + d.newCards, 0),
      totalReviews: preview.days.reduce((sum, d) => sum + d.reviews, 0) + preview.overdue.reviews,
      reviewOnlyDays: reviewOnlyDays === preview.days.length ? 0 : reviewOnlyDays,
      words: preview.total,
      journey:
        answers.journey && deadline
          ? {
              milestoneOn: deadline,
              milestoneWords: answers.journey.milestoneWords,
              finishOn: answers.journey.finishOn,
            }
          : null,
      ownPace:
        own && typeof answers.minutes === 'number'
          ? { minutes: answers.minutes, finishOn: own.finishOn }
          : null,
    };
  };

  const optionsOf = (answers: CoachAnswers): CoachOption[] => {
    const { placeIds } = answers;
    if (!placeIds?.length) return [];
    const own = typeof answers.minutes === 'number' ? answers.minutes : null;
    const times = [...new Set([...STARTER_MINUTES, ...(own === null ? [] : [own])])].sort(
      (a, b) => a - b,
    );
    const options: CoachOption[] = [];
    for (const minutes of times) {
      const plan = ownPaceOf(placeIds, minutes);
      if (!plan) continue;
      options.push({
        id: `own-${minutes}`,
        change: { deadline: OWN_PACE, minutes },
        minutes,
        finishOn: plan.finishOn,
        newToday: plan.preview.days[0]?.newCards ?? 0,
      });
    }
    // By a day: the engine's suggestion for the learner's own time (when one fits).
    if (own !== null) {
      const day = suggestDeadline(placeIds, own);
      const preview =
        day && previewOf({ finalCheck: false, placeIds, deadline: day, minutes: own });
      if (day && preview) {
        options.push({
          id: `by-${own}`,
          change: { deadline: day, minutes: own },
          minutes: own,
          finishOn: day,
          newToday: preview.days[0]?.newCards ?? 0,
        });
      }
    }
    return options;
  };

  return { today, places, factsOf, planOf, optionsOf };
}
