// Which cards a study session shows, and in what order. Pure: no database or React.

/** How many never-studied cards a day may introduce (per learning language). */
export const NEW_CARDS_PER_DAY = 20;

export type QueueItem = {
  id: string;
  /** When the card is next due (review_states.due). */
  due: Date;
  /** 0 New (never studied), 1 Learning, 2 Review, 3 Relearning. */
  state: number;
  createdAt: Date;
};

/** Midnight at the start of `now`'s day, in the phone's time zone. */
export function startOfLocalDay(now: Date): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** The first moment of the next day, in the phone's time zone. */
export function startOfNextLocalDay(now: Date): Date {
  const d = startOfLocalDay(now);
  d.setDate(d.getDate() + 1);
  return d;
}

/**
 * Today's queue, as card ids: first studied cards due today (most overdue first), then up to
 * `newCardsLeft` never-studied cards, oldest added first (learn words in the order collected).
 * `early`: studied cards to review today although not due yet (a goal's deadline top-up).
 */
export function buildQueue(
  items: readonly QueueItem[],
  now: Date,
  newCardsLeft: number,
  early: ReadonlySet<string> = new Set(),
): string[] {
  const endOfToday = startOfNextLocalDay(now).getTime();
  const byTime = (a: number, b: number, idA: string, idB: string) =>
    a - b || (idA < idB ? -1 : idA > idB ? 1 : 0);

  const reviews = items
    .filter((item) => item.state !== 0 && (item.due.getTime() < endOfToday || early.has(item.id)))
    .sort((a, b) => byTime(a.due.getTime(), b.due.getTime(), a.id, b.id));
  const fresh = items
    .filter((item) => item.state === 0)
    .sort((a, b) => byTime(a.createdAt.getTime(), b.createdAt.getTime(), a.id, b.id))
    .slice(0, Math.max(0, newCardsLeft));

  return [...reviews, ...fresh].map((item) => item.id);
}

/**
 * Every card, in study order: today's queue first (buildQueue), then cards not due yet (the
 * one due soonest first), then new cards beyond today's allowance (oldest added first).
 * Nothing is ever left out: a card answered "Easy" still comes, just later.
 */
export function orderAllCards(
  items: readonly QueueItem[],
  now: Date,
  newCardsLeft: number,
  early: ReadonlySet<string> = new Set(),
): string[] {
  const today = buildQueue(items, now, newCardsLeft, early);
  const inToday = new Set(today);
  const rest = items.filter((item) => !inToday.has(item.id));
  const time = (d: Date) => d.getTime();
  const byThen = (a: number, b: number, idA: string, idB: string) =>
    a - b || (idA < idB ? -1 : idA > idB ? 1 : 0);
  const later = rest
    .filter((item) => item.state !== 0)
    .sort((a, b) => byThen(time(a.due), time(b.due), a.id, b.id));
  const moreNew = rest
    .filter((item) => item.state === 0)
    .sort((a, b) => byThen(time(a.createdAt), time(b.createdAt), a.id, b.id));
  return [...today, ...[...later, ...moreNew].map((item) => item.id)];
}
