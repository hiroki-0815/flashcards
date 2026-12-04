// Today's numbers (core layer): what is waiting, the streak and simple progress.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { countAllCards } from '@/features/cards/cardService';

import { startOfLocalDay } from './queue';
import { countCardsAnsweredSince, countLearnedCards, listAnswerTimes } from './statsRepository';
import { currentStreak } from './streak';
import { getDueCards } from './studyQueueService';
import { listCardsWithProgress } from './studyQueueRepository';

export type TodayStats = {
  /** Cards studied before that are due today. */
  reviewsDue: number;
  /** Never-studied cards in today's session (within the daily new-card limit). */
  newDue: number;
  /** Days in a row with at least one answer (alive until today is over). */
  streak: number;
  /** Whether today already has an answer (else the streak needs one today). */
  studiedToday: boolean;
  /** Different cards answered today, practice included. */
  cardsStudiedToday: number;
  /** Cards that reached the long-term Review stage, and all cards. */
  learned: number;
  total: number;
};

export function getTodayStats(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): TodayStats {
  const due = getDueCards(db, { kind: 'library' }, language, now);
  const stateOf = new Map(
    listCardsWithProgress(db, language, undefined).map((row) => [row.card.id, row.state]),
  );
  const newDue = due.filter((card) => stateOf.get(card.id) === 0).length;
  const cardsStudiedToday = countCardsAnsweredSince(db, language, startOfLocalDay(now));
  return {
    reviewsDue: due.length - newDue,
    newDue,
    streak: currentStreak(listAnswerTimes(db, language), now),
    studiedToday: cardsStudiedToday > 0,
    cardsStudiedToday,
    learned: countLearnedCards(db, language),
    total: countAllCards(db, language),
  };
}
