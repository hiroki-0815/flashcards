// Card rules (core layer). Queries live in cardRepository.ts; screens call these via hooks.
import type { CardExample, CardSource } from '@/db/schema';
import type { Db } from '@/db/types';
import { newId } from '@/db/ids';
import { findActiveFolder } from '@/features/library/folderRepository';
import { insertNewReviewState } from '@/features/study/reviewStateRepository';
import { AppError } from '@/lib/errors';

import {
  cardRowExists,
  findActiveCard,
  insertCard,
  listActiveCards,
  setActiveCardFolder,
  softDeleteCard,
  updateActiveCard,
  type Card,
  type CardContentRow,
} from './cardRepository';
import { cleanOptionalText, normalizeTerm } from '@/lib/text';

export type { Card };

type OptionalText = string | null;

export type CardContentInput = {
  term: string;
  reading?: OptionalText;
  meaning?: OptionalText;
  examples?: CardExample[];
  nuance?: OptionalText;
  notes?: OptionalText;
};

export type NewCardInput = CardContentInput & {
  /** Omit or null = Inbox. */
  folderId?: string | null;
  source?: CardSource;
};

/** Fields left `undefined` are not changed; null or blank clears a field. */
export type CardContentPatch = Partial<CardContentInput>;

function requireTerm(term: string): string {
  const cleaned = cleanOptionalText(term);
  if (!cleaned) throw new AppError('card/term-empty');
  return cleaned;
}

/** Drops blank example rows; an English translation without Japanese is an error, not dropped. */
function cleanExamples(examples: CardExample[]): CardExample[] {
  const result: CardExample[] = [];
  for (const example of examples) {
    const sentence = cleanOptionalText(example.sentence) ?? '';
    const translation = cleanOptionalText(example.translation) ?? '';
    if (!sentence && !translation) continue;
    if (!sentence) throw new AppError('card/example-missing-sentence');
    result.push({ sentence, translation });
  }
  return result;
}

function toContentRow(patch: CardContentPatch): CardContentRow {
  const row: CardContentRow = {};
  if (patch.term !== undefined) {
    row.term = requireTerm(patch.term);
    row.termNormalized = normalizeTerm(row.term);
  }
  if (patch.reading !== undefined) row.reading = cleanOptionalText(patch.reading);
  if (patch.meaning !== undefined) row.meaning = cleanOptionalText(patch.meaning);
  if (patch.nuance !== undefined) row.nuance = cleanOptionalText(patch.nuance);
  if (patch.notes !== undefined) row.notes = cleanOptionalText(patch.notes);
  if (patch.examples !== undefined) row.examples = cleanExamples(patch.examples);
  return row;
}

/**
 * Creates a card and its learning-progress row together (all or nothing).
 * New cards go to the Inbox unless an existing folder is given.
 */
export function createCard(db: Db, input: NewCardInput, now: Date = new Date()): Card {
  const content = toContentRow(input);
  const id = newId();
  const folderId = input.folderId ?? null;

  // Expo's Drizzle transactions are synchronous: the callback must not be async.
  db.transaction((tx) => {
    if (folderId !== null && !findActiveFolder(tx, folderId)) {
      throw new AppError('folder/not-found');
    }
    insertCard(tx, {
      id,
      folderId,
      term: content.term!,
      termNormalized: content.termNormalized!,
      reading: content.reading ?? null,
      meaning: content.meaning ?? null,
      examples: content.examples ?? [],
      nuance: content.nuance ?? null,
      notes: content.notes ?? null,
      source: input.source ?? 'manual',
      createdAt: now,
      updatedAt: now,
    });
    insertNewReviewState(tx, id, now);
  });

  return findActiveCard(db, id)!;
}

export function getCard(db: Db, id: string): Card | null {
  return findActiveCard(db, id) ?? null;
}

/** Cards directly in a folder (null = Inbox), newest first. Deleted cards never appear. */
export function listCards(db: Db, folderId: string | null): Card[] {
  return listActiveCards(db, folderId);
}

/** Edits card content only. Folder and learning progress are never touched here. */
export function updateCard(
  db: Db,
  id: string,
  patch: CardContentPatch,
  now: Date = new Date(),
): Card {
  const row = toContentRow(patch);
  if (updateActiveCard(db, id, row, now) === 0) throw new AppError('card/not-found');
  return findActiveCard(db, id)!;
}

/**
 * Soft-deletes a card (kept for sync and undo; progress kept too).
 * Deleting an already-deleted card is a no-op, so a double tap is harmless.
 */
/**
 * Moves a card to another folder (null = Inbox). Only its place changes: content and
 * learning progress stay as they are. Moving to where it already is changes nothing.
 */
export function moveCard(
  db: Db,
  id: string,
  folderId: string | null,
  now: Date = new Date(),
): Card {
  return db.transaction((tx) => {
    const card = findActiveCard(tx, id);
    if (!card) throw new AppError('card/not-found');
    if (card.folderId === folderId) return card;
    if (folderId !== null && !findActiveFolder(tx, folderId))
      throw new AppError('folder/not-found');
    setActiveCardFolder(tx, id, folderId, now);
    return findActiveCard(tx, id)!;
  });
}

export function deleteCard(db: Db, id: string, now: Date = new Date()): void {
  if (softDeleteCard(db, id, now) > 0) return;
  if (!cardRowExists(db, id)) throw new AppError('card/not-found');
}
