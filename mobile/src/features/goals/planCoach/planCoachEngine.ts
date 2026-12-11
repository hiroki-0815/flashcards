// Study Coach, words first (P4): what the conversation reads from the app. The places the
// learner can pick (with counts), and the plan for a request, from the one planning result
// (`memorizationPlan`). Reads only; saves nothing. One engine per conversation: the moment the
// coach opened is the plan's "now", so the same request always gives the same plan (and the
// engine's cache reuses its simulations).
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { getFolderTree } from '@/features/library/folderService';
import { getDesiredRetention } from '@/features/settings/settingsService';

import { draftScopes, goalPlaces, LIBRARY_PLACE, type GoalPlaceInput } from '../coach/coachPlaces';
import { toDayKey, type DayKey } from '../goalPlan';
import { countsFor } from '../goalService';
import { explainMemorizationPlan, memorizationPlanResult } from '../memorizationService';
import type { PlanExplanation } from '../memorizationPlan';
import type { PlanRequest, PlanResult, Selection } from './planConversation';

/** A place the coach offers. */
export type PlaceOption = GoalPlaceInput & { notStarted: number };

export type PlanCoachEngine = {
  today: DayKey;
  now: Date;
  /** FSRS desired recall (Settings), in percent. */
  retention: number;
  /** Every place with cards: all cards, the Inbox, folders (paths), with counts. */
  places: PlaceOption[];
  /** All cards in the library. */
  cards: number;
  selection: (placeIds: string[]) => Selection;
  plan: (
    request: PlanRequest,
    signal?: AbortSignal,
    onStep?: (minutes: number | null) => void,
  ) => Promise<PlanResult>;
  explain: (request: PlanRequest, signal?: AbortSignal) => Promise<PlanExplanation>;
};

export function createPlanCoachEngine(
  db: Db,
  language: LearningLanguage,
  now: Date,
  names: { allCards: string; inbox: string; separator: string },
): PlanCoachEngine {
  const inboxCount = countsFor(db, language, [{ kind: 'folder', folderId: null }], now).total;
  const all = goalPlaces({
    allCardsName: names.allCards,
    inboxName: names.inbox,
    inboxCount,
    folders: getFolderTree(db, language),
  });
  const places: PlaceOption[] = all
    .filter((p) => p.cards > 0)
    .map((p) => ({
      ...p,
      notStarted: countsFor(db, language, draftScopes([p.id]), now).notStarted,
    }));
  const nameOf = new Map(all.map((p) => [p.id, p.name]));
  const goalOf = (request: PlanRequest) => ({
    scopes: draftScopes(request.placeIds),
    words: null,
    minutesPerDay: request.minutes,
    deadline: request.deadline,
  });
  return {
    today: toDayKey(now),
    now,
    retention: Math.round(getDesiredRetention(db) * 100),
    places,
    cards: all.find((p) => p.id === LIBRARY_PLACE)?.cards ?? 0,
    selection: (placeIds) => {
      const counts = countsFor(db, language, draftScopes(placeIds), now);
      return {
        name: placeIds.map((id) => nameOf.get(id) ?? '').join(names.separator),
        words: counts.total,
        notStarted: counts.notStarted,
      };
    },
    plan: (request, signal, onStep) =>
      memorizationPlanResult(db, language, goalOf(request), request.target, {
        now,
        signal,
        onStep,
      }),
    explain: (request, signal) =>
      explainMemorizationPlan(db, language, goalOf(request), request.target, { now, signal }),
  };
}
