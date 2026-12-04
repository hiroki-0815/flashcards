// Study rules (core layer): grading a card. Scheduling math lives in scheduler.ts.
import { newId } from '@/db/ids';
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { findActiveCard } from '@/features/cards/cardRepository';
import { getDesiredRetention } from '@/features/settings/settingsService';
import { AppError } from '@/lib/errors';

import {
  findReviewState,
  insertReviewLog,
  listLastRatings,
  saveReviewState,
  type ReviewStateRow,
} from './reviewStateRepository';
import { review, type Progress, type ReviewGrade } from './scheduler';

const RATING_NUMBER: Record<ReviewGrade, number> = { again: 1, hard: 2, good: 3, easy: 4 };

/** A never-studied card's progress (used if a card somehow has no progress row). */
const newProgress = (now: Date): Progress => ({
  due: now,
  stability: 0,
  difficulty: 0,
  scheduledDays: 0,
  learningSteps: 0,
  reps: 0,
  lapses: 0,
  state: 0,
  lastReview: null,
});

const toProgress = ({ cardId: _cardId, updatedAt: _updatedAt, ...progress }: ReviewStateRow) =>
  progress;

/** The card's learning progress, or a fresh one if it was never studied. */
export function getProgress(db: Db, cardId: string, now: Date = new Date()): Progress {
  const row = findReviewState(db, cardId);
  return row ? toProgress(row) : newProgress(now);
}

/**
 * Records the learner's answer for a card: its progress moves on (FSRS) and the answer is
 * added to the history, together (all or nothing). Saved on tap, so nothing is lost if the
 * app closes mid-session. `sessionId`: the study session it was given in.
 */
export function gradeCard(
  db: Db,
  cardId: string,
  grade: ReviewGrade,
  now: Date = new Date(),
  sessionId: string | null = null,
) {
  return db.transaction((tx) => {
    if (!findActiveCard(tx, cardId)) throw new AppError('card/not-found');
    const row = findReviewState(tx, cardId);
    const before = row ? toProgress(row) : newProgress(now);
    const { progress, record } = review(before, grade, now, getDesiredRetention(tx));

    saveReviewState(tx, { cardId, ...progress, updatedAt: now });
    insertReviewLog(tx, {
      id: newId(),
      cardId,
      rating: RATING_NUMBER[grade],
      stateBefore: record.stateBefore,
      dueBefore: record.dueBefore,
      stability: record.stability,
      difficulty: record.difficulty,
      scheduledDays: record.scheduledDays,
      reviewedAt: now,
      sessionId,
      createdAt: now,
      updatedAt: now,
    });
    return progress;
  });
}

const GRADE_OF_RATING: Record<number, ReviewGrade> = {
  1: 'again',
  2: 'hard',
  3: 'good',
  4: 'easy',
};

/** The last answer given to each card of a language (cards never answered are absent). */
export function getLastGrades(db: Db, language: LearningLanguage): Map<string, ReviewGrade> {
  const grades = new Map<string, ReviewGrade>();
  for (const [cardId, rating] of listLastRatings(db, language)) {
    const grade = GRADE_OF_RATING[rating];
    if (grade) grades.set(cardId, grade);
  }
  return grades;
}
