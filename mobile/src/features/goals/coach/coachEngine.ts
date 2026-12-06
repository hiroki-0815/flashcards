// Study Coach (C3): the coach's numbers, from the planning engine (counts, FSRS due dates, the
// workload forecast and fit check). Reads only; saves nothing. One engine per conversation:
// the forecast for a set of answers is worked out once and reused (the fit check is the slow
// part).
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { getFolderTree } from '@/features/library/folderService';
import type { StudyScope } from '@/features/study/studyScope';

import { addDays, daysBetween, fromDayKey, toDayKey, type DayKey } from '../goalPlan';
import { cardsOf, countsFor } from '../goalService';
import {
  fewerWordsThatFit,
  previewGoal,
  type FewerWords,
  type GoalPreview,
} from '../workloadService';
import { draftScopes, goalPlaces, type GoalPlaceInput } from './coachPlaces';
import type { CoachAnswers, CoachFacts, PlanFacts } from './coachState';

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
  /** Words in the goal, and in its places (equal unless the learner chose fewer words). */
  words: number;
  wordsInPlaces: number;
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
    const key = JSON.stringify([answers.placeIds, answers.deadline, minutes, answers.words]);
    let preview = previews.get(key);
    if (!preview) {
      preview = previewGoal(
        db,
        language,
        {
          scopes: draftScopes(answers.placeIds),
          words: answers.words ?? null,
          deadline: answers.deadline,
          minutesPerDay: minutes,
        },
        now,
      );
      previews.set(key, preview);
    }
    return preview;
  };

  // A smaller goal that fits: worked out only when a goal does not fit, once per answers.
  const fewers = new Map<string, FewerWords | null>();
  const fewerOf = (placeIds: string[], deadline: DayKey, minutes: number): FewerWords | null => {
    const key = JSON.stringify([placeIds, deadline, minutes]);
    if (!fewers.has(key)) {
      fewers.set(
        key,
        fewerWordsThatFit(
          db,
          language,
          { scopes: draftScopes(placeIds), deadline, minutesPerDay: minutes },
          now,
        ),
      );
    }
    return fewers.get(key) ?? null;
  };

  const library = countsFor(db, language, [{ kind: 'library' }], now);
  const libraryFacts = {
    total: library.total,
    learned: library.learned,
    dueToday: dueToday([{ kind: 'library' }]),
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
        days: daysBetween(today, answers.deadline) + 1,
        dailyNew: preview.dailyNew,
        busiestMinutes: preview.busiestMinutes,
        overdueReviews: preview.overdue.reviews,
        overdueMinutes: preview.overdue.minutes,
        fits: fit.fits,
        minutesNeeded: fit.fits ? null : fit.minutesNeeded,
        earliestDeadline: fit.fits ? null : fit.earliestDeadline,
        todayNew: first?.newCards ?? 0,
        todayMinutes: (first?.minutes ?? 0) + preview.overdue.minutes,
        words: preview.total,
        fewer: null,
      };
      if (!fit.fits && typeof answers.minutes === 'number') {
        const fewer = fewerOf(answers.placeIds!, answers.deadline, answers.minutes);
        // Offered only if it is really fewer than the goal has now.
        if (fewer && fewer.words.length < preview.total) {
          plan.fewer = { words: fewer.words, of: fewer.wordsInPlaces };
        }
      }
    }
    return { library: libraryFacts, places: placeFacts, plan };
  };

  const planOf = (answers: CoachAnswers): CoachPlan | null => {
    const preview = previewOf(answers);
    if (!preview || !answers.deadline) return null;
    let reviewOnlyDays = 0;
    for (let i = preview.days.length - 1; i >= 0 && preview.days[i].newCards === 0; i--)
      reviewOnlyDays++;
    return {
      preview,
      days: daysBetween(today, answers.deadline) + 1,
      totalNew: preview.days.reduce((sum, d) => sum + d.newCards, 0),
      totalReviews: preview.days.reduce((sum, d) => sum + d.reviews, 0) + preview.overdue.reviews,
      reviewOnlyDays: reviewOnlyDays === preview.days.length ? 0 : reviewOnlyDays,
      words: preview.total,
      wordsInPlaces: preview.wordsInPlaces,
    };
  };

  return { today, places, factsOf, planOf };
}
