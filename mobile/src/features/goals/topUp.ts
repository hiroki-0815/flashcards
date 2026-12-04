// Deadline top-up (Phase 7B P5). Pure: no database or React. In a goal's last days, cards
// that won't come back before the deadline but would probably be forgotten by then are
// brought forward. FSRS still schedules them: an early "Good" only strengthens a card.
import { predictRecall, type Progress } from '@/features/study/scheduler';

import { daysBetween, fromDayKey, toDayKey, type DayKey } from './goalPlan';

/** The top-up runs on the goal's last this-many days (the deadline included). */
export const TOP_UP_DAYS = 3;

export type TopUpInput = {
  now: Date;
  deadline: DayKey;
  retention: number;
  /** The goal's cards with their progress. */
  cards: readonly { id: string; progress: Progress }[];
  /** Goal cards already brought forward and answered today (today's share includes them). */
  doneToday: number;
  /** Answers still free today within the learner's minutes; null = no limit given. */
  budget: number | null;
};

/** The start of the day after `day`: the deadline day counts in full. */
function endOfDay(day: DayKey): Date {
  const end = fromDayKey(day)!;
  end.setDate(end.getDate() + 1);
  return end;
}

/**
 * Cards to bring forward today, weakest first: studied cards not due again before the end of
 * the deadline day whose predicted recall then is below the memory target. Spread over the
 * days left, and never more than the budget.
 */
export function pickTopUps(input: TopUpInput): string[] {
  const daysLeft = daysBetween(toDayKey(input.now), input.deadline) + 1;
  if (daysLeft < 1 || daysLeft > TOP_UP_DAYS) return [];
  const end = endOfDay(input.deadline);

  const weak = input.cards
    .filter(({ progress }) => progress.state !== 0 && progress.due >= end)
    .map(({ id, progress }) => ({ id, recall: predictRecall(progress, end) }))
    .filter(({ recall }) => recall < input.retention)
    .sort((a, b) => a.recall - b.recall || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  // Today's share is fixed for the day: cards already brought forward today count toward it.
  const share = Math.ceil((weak.length + input.doneToday) / daysLeft) - input.doneToday;
  const count = Math.max(0, Math.min(share, input.budget ?? Infinity));
  return weak.slice(0, count).map(({ id }) => id);
}
