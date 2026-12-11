// Today's study list (unified study, U1). Pure: no database or React. One list drives Today's
// progress ring, the study session and the goal details, so their numbers always agree.
//
// What's on it: due reviews from the whole library (most overdue first; a goal's deadline
// top-ups too), and today's new words: the goal's daily share from its places, or the usual
// allowance without a goal. New words are spread evenly through the reviews, the first within
// the first few cards, so even a short session gets its share and reviews can't crowd them
// out. Words already studied today are done for the day (a word answered "Again" comes back in
// the same session, not as more work left).
import { startOfNextLocalDay, type QueueItem } from './queue';

/** How many never-studied words a day brings without a goal. */
export const NEW_WORDS_PER_DAY = 10;
/** Reviews before the first new word of a session (so it comes early, not last). */
const LEAD_REVIEWS = 2;

export type DailyPlanInput = {
  /** Every card of the language. */
  items: readonly QueueItem[];
  now: Date;
  /** Cards answered today (any answer): done for the day. */
  studiedToday: ReadonlySet<string>;
  /** Cards new words may come from (the goal's places, or every card). */
  newPool: ReadonlySet<string> | null;
  /** New words to start today in all (the goal's daily share, or NEW_WORDS_PER_DAY). */
  newPerDay: number;
  /** New words from the pool already started today. */
  newStartedToday: number;
  /** Studied cards to review today although not due yet (a goal's deadline top-up). */
  early?: ReadonlySet<string>;
  /** At most this many more reviews today (a goal's minutes a day); null = no limit. */
  reviewBudget?: number | null;
};

export type DailyPlan = {
  /** What's left today, in study order (reviews with new words spread through them). */
  queue: string[];
  reviewsLeft: number;
  /**
   * Every review due today, the daily time's cap aside: more than `reviewsLeft` when the time
   * can't take them all (the rest move to later days). Shown apart, never as today's list.
   */
  reviewsDue: number;
  /** Of those, reviews of the goal's words (the new-word pool); 0 without a goal. */
  goalReviewsLeft: number;
  newLeft: number;
};

const byThen = (a: number, b: number, idA: string, idB: string) =>
  a - b || (idA < idB ? -1 : idA > idB ? 1 : 0);

export function planDay(input: DailyPlanInput): DailyPlan {
  const { items, now, studiedToday } = input;
  const early = input.early ?? new Set<string>();
  const endOfToday = startOfNextLocalDay(now).getTime();
  const open = items.filter((item) => !studiedToday.has(item.id));

  let reviews = open
    .filter((item) => item.state !== 0 && (item.due.getTime() < endOfToday || early.has(item.id)))
    .sort((a, b) => byThen(a.due.getTime(), b.due.getTime(), a.id, b.id));
  const reviewsDue = reviews.length;
  if (input.reviewBudget != null) reviews = reviews.slice(0, Math.max(0, input.reviewBudget));

  const newLeft = Math.max(0, input.newPerDay - input.newStartedToday);
  const fresh = open
    .filter((item) => item.state === 0 && (!input.newPool || input.newPool.has(item.id)))
    .sort((a, b) => byThen(a.createdAt.getTime(), b.createdAt.getTime(), a.id, b.id))
    .slice(0, newLeft);

  return {
    queue: interleave(
      reviews.map((r) => r.id),
      fresh.map((f) => f.id),
    ),
    reviewsLeft: reviews.length,
    reviewsDue,
    goalReviewsLeft: input.newPool ? reviews.filter((r) => input.newPool!.has(r.id)).length : 0,
    newLeft: fresh.length,
  };
}

/**
 * New words spread evenly through the reviews: the first after LEAD_REVIEWS reviews, then
 * one every (reviews − 2)/new reviews. 30 reviews and 3 new: new at positions 3, 13 and 23.
 */
export function interleave(reviews: readonly string[], fresh: readonly string[]): string[] {
  if (fresh.length === 0) return [...reviews];
  const r = reviews.length;
  const lead = Math.min(LEAD_REVIEWS, r);
  const out: string[] = [];
  let taken = 0;
  fresh.forEach((id, k) => {
    const before = Math.min(r, lead + Math.floor((k * (r - lead)) / fresh.length));
    while (taken < before) out.push(reviews[taken++]);
    out.push(id);
  });
  while (taken < r) out.push(reviews[taken++]);
  return out;
}

/**
 * Extra practice after today's list: studied words not studied today, the ones due soonest
 * (weakest) first. Never new words, so a goal keeps its planned pace.
 */
export function extraPractice(
  items: readonly QueueItem[],
  studiedToday: ReadonlySet<string>,
): string[] {
  return items
    .filter((item) => item.state !== 0 && !studiedToday.has(item.id))
    .sort((a, b) => byThen(a.due.getTime(), b.due.getTime(), a.id, b.id))
    .map((item) => item.id);
}
