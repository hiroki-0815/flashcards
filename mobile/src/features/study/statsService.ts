// Today's numbers (core layer): the streak and simple progress.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { countAllCards } from '@/features/cards/cardService';

import { startOfLocalDay } from './queue';
import { isMemoryEstablished } from './memory';
import { countCardsAnsweredSince, listAnswerTimes } from './statsRepository';
import { listCardsWithProgress } from './studyQueueRepository';
import { currentStreak } from './streak';

// What is left today (reviews and new words) comes from today's list (dailyPlanService).
export type TodayStats = {
  /** Days in a row with at least one answer (alive until today is over). */
  streak: number;
  /** Whether today already has an answer (else the streak needs one today). */
  studiedToday: boolean;
  /** Different cards answered today, practice included. */
  cardsStudiedToday: number;
  /** Cards with memory established now (memory.ts), and all cards. */
  established: number;
  total: number;
};

export function getTodayStats(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): TodayStats {
  const cardsStudiedToday = countCardsAnsweredSince(db, language, startOfLocalDay(now));
  return {
    streak: currentStreak(listAnswerTimes(db, language), now),
    studiedToday: cardsStudiedToday > 0,
    cardsStudiedToday,
    established: listCardsWithProgress(db, language, undefined).filter((row) =>
      isMemoryEstablished(row, now),
    ).length,
    total: countAllCards(db, language),
  };
}
