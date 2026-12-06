// Resuming study sessions (core layer). Answers are saved separately (reviewService), on tap;
// this only remembers where a session stopped.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { findActiveCard, type Card } from '@/features/cards/cardRepository';

import { startOfLocalDay } from './queue';
import {
  endOtherSessions,
  endStudySession,
  findLastSessionEnd,
  findLatestUnfinishedSession,
  findStudySession,
  updateElapsed,
  upsertStudySession,
  type StudySessionRow,
} from './studySessionRepository';
import type { StudyScope } from './studyQueueService';

export type StudyMode = 'due' | 'all';
/** 'final-check': a goal's one pass through its cards on the last day (Phase 7B P7). */
export type SessionPurpose = 'study' | 'final-check';

/** A session in progress: what it studies and where it is. */
export type SessionProgress = {
  id: string;
  language: LearningLanguage;
  scope: StudyScope;
  mode: StudyMode;
  purpose: SessionPurpose;
  /** The goal a final check belongs to; null for normal sessions. */
  planId: string | null;
  timeLimitSec: number | null;
  startedAt: Date;
  cardIds: readonly string[];
  /** Index of the next card to show in `cardIds`. */
  position: number;
  elapsedMs: number;
};

/**
 * What a session is: today's list (the whole library), extra practice after it, one folder
 * from Library, or a goal's final check.
 */
export type SessionKind = 'today' | 'extra' | 'folder' | 'final-check';

export function kindOf(session: Pick<SessionProgress, 'purpose' | 'mode' | 'scope'>): SessionKind {
  if (session.purpose === 'final-check') return 'final-check';
  if (session.mode === 'all') return 'extra';
  return session.scope.kind === 'library' ? 'today' : 'folder';
}

/**
 * Remembers where a session is (after each answer). Only one session per language can be
 * resumed: saving one ends any other unfinished one. `finished` ends this one too.
 */
export function saveSessionProgress(
  db: Db,
  session: SessionProgress,
  finished: boolean,
  now: Date = new Date(),
) {
  db.transaction((tx) => {
    endOtherSessions(tx, session.language, session.id, now);
    upsertStudySession(tx, {
      id: session.id,
      language: session.language,
      scope: session.scope.kind,
      folderId: session.scope.kind === 'folder' ? session.scope.folderId : null,
      mode: session.mode,
      purpose: session.purpose,
      planId: session.planId,
      cardIds: [...session.cardIds],
      position: Math.min(session.position, session.cardIds.length),
      timeLimitSec: session.timeLimitSec,
      elapsedMs: Math.max(0, Math.round(session.elapsedMs)),
      startedAt: session.startedAt,
      endedAt: finished ? now : null,
      updatedAt: now,
    });
  });
}

/** Saves the time spent so far (e.g. when the app goes to the background). */
export function saveSessionTime(db: Db, id: string, elapsedMs: number, now: Date = new Date()) {
  updateElapsed(db, id, Math.max(0, Math.round(elapsedMs)), now);
}

/** The learner closed the session on purpose: it is not offered for resuming. */
export function endSession(db: Db, id: string, now: Date = new Date()) {
  endStudySession(db, id, now);
}

const toScope = (row: StudySessionRow): StudyScope =>
  row.scope === 'library' ? { kind: 'library' } : { kind: 'folder', folderId: row.folderId };

/**
 * A session to resume, with only the cards that still exist: deleted cards are skipped and
 * the position moves with them, so no remaining card is lost or repeated.
 */
export function loadSession(
  db: Db,
  id: string,
): { session: SessionProgress; cards: Card[] } | null {
  const row = findStudySession(db, id);
  if (!row || row.endedAt) return null;
  const cards: Card[] = [];
  let position = 0;
  row.cardIds.forEach((cardId, i) => {
    const card = findActiveCard(db, cardId);
    if (!card) return;
    cards.push(card);
    if (i < row.position) position++;
  });
  return {
    cards,
    session: {
      id: row.id,
      language: row.language,
      scope: toScope(row),
      mode: row.mode,
      purpose: row.purpose,
      planId: row.planId,
      timeLimitSec: row.timeLimitSec,
      startedAt: row.startedAt,
      cardIds: cards.map((c) => c.id),
      position,
      elapsedMs: row.elapsedMs,
    },
  };
}

/**
 * The interrupted session Today offers to continue: unfinished, last used today (a queue
 * from an earlier day is out of date), with at least one card left.
 */
export function findResumableSession(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): { id: string; cardsLeft: number; kind: SessionKind } | null {
  const row = findLatestUnfinishedSession(db, language);
  if (!row || row.updatedAt < startOfLocalDay(now)) return null;
  const loaded = loadSession(db, row.id);
  if (!loaded) return null;
  const cardsLeft = loaded.cards.length - loaded.session.position;
  return cardsLeft > 0 ? { id: row.id, cardsLeft, kind: kindOf(loaded.session) } : null;
}

/** When the language's last study session ended (null if none has): changes only when one ends. */
export function lastSessionEnd(db: Db, language: LearningLanguage): Date | null {
  return findLastSessionEnd(db, language);
}
