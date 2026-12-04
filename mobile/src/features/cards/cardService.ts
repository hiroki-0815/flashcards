// Card rules (core layer). Queries live in cardRepository.ts; screens call these via hooks.
import type { CardExample, CardSource, LearningLanguage } from '@/db/schema';
import type { Db, DbOrTx } from '@/db/types';
import { newId } from '@/db/ids';
import { findActiveFolder, listActiveFolderNames } from '@/features/library/folderRepository';
import { insertNewReviewState } from '@/features/study/reviewStateRepository';
import { AppError } from '@/lib/errors';

import {
  cardRowExists,
  countActiveCardsInLanguage,
  findActiveCard,
  insertCard,
  listActiveCards,
  listActiveCardsInLanguage,
  setActiveCardFolder,
  setCardPosition,
  softDeleteCard,
  topCardPosition,
  updateActiveCard,
  type Card,
  type CardContentRow,
} from './cardRepository';
import { cleanOptionalText, normalizeTerm } from '@/lib/text';

import { findDuplicates } from './duplicates';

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
  /** The library it belongs to (default Japanese). */
  language?: LearningLanguage;
  /** Omit or null = that language's Inbox. Must be a folder of the same language. */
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

/** Drops blank example rows; a translation without its sentence is an error, not dropped. */
function cleanExamples(examples: CardExample[]): CardExample[] {
  const result: CardExample[] = [];
  for (const example of examples) {
    const sentence = cleanOptionalText(example.sentence) ?? '';
    const translation = cleanOptionalText(example.translation) ?? '';
    if (!sentence && !translation) continue;
    if (!sentence) throw new AppError('card/example-missing-sentence');
    const reading = cleanOptionalText(example.reading);
    result.push(reading ? { sentence, translation, reading } : { sentence, translation });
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
  const language = input.language ?? 'ja';

  // Expo's Drizzle transactions are synchronous: the callback must not be async.
  db.transaction((tx) => {
    // A folder of the other language's library is not a place this card can go.
    if (folderId !== null && findActiveFolder(tx, folderId)?.language !== language) {
      throw new AppError('folder/not-found');
    }
    insertCard(tx, {
      id,
      folderId,
      language,
      position: positionAboveAll(tx, folderId, language),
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

/**
 * One language's cards directly in a folder (null = that language's Inbox), in the learner's
 * order (new and moved-in cards on top; never reordered = newest first). Deleted cards never
 * appear.
 */
export function listCards(
  db: Db,
  folderId: string | null,
  language: LearningLanguage = 'ja',
): Card[] {
  return listActiveCards(db, folderId, language);
}

/** Every card in one language's library (all folders and the Inbox), newest first. */
export function listAllCards(db: Db, language: LearningLanguage): Card[] {
  return listActiveCardsInLanguage(db, language);
}

export function countAllCards(db: Db, language: LearningLanguage): number {
  return countActiveCardsInLanguage(db, language);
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
    // Only folders in the card's own language's library.
    if (folderId !== null && findActiveFolder(tx, folderId)?.language !== card.language)
      throw new AppError('folder/not-found');
    // It arrives on top of its new list, where the learner sees it.
    setActiveCardFolder(tx, id, folderId, positionAboveAll(tx, folderId, card.language), now);
    return findActiveCard(tx, id)!;
  });
}

/**
 * Soft-deletes a card (kept for sync and undo; progress kept too).
 * Deleting an already-deleted card is a no-op, so a double tap is harmless.
 */
export function deleteCard(db: Db, id: string, now: Date = new Date()): void {
  if (softDeleteCard(db, id, now) > 0) return;
  if (!cardRowExists(db, id)) throw new AppError('card/not-found');
}

/** A saved card that looks like the word being typed, and where it is (null = the Inbox). */
export type DuplicateCard = {
  id: string;
  term: string;
  reading: string | null;
  folderName: string | null;
};

/**
 * Saved cards of the language that look like the typed word (duplicates.ts), so the form can
 * warn. A warning only: the same written word can be saved twice on purpose.
 */
export function findDuplicateCards(
  db: Db,
  language: LearningLanguage,
  typed: { term: string; reading: string | null },
  excludeId?: string,
): DuplicateCard[] {
  if (typed.term.trim() === '') return [];
  const folderNames = listActiveFolderNames(db, language);
  return findDuplicates(typed, listActiveCardsInLanguage(db, language), excludeId).map((card) => ({
    id: card.id,
    term: card.term,
    reading: card.reading,
    // A card whose folder is gone shows as in the Inbox, like everywhere else.
    folderName: card.folderId ? (folderNames.get(card.folderId) ?? null) : null,
  }));
}

/**
 * Moves several cards to a folder (null = the Inbox), all or nothing. Learning progress is
 * untouched. Cards already gone (deleted meanwhile) or already there are skipped. Returns how
 * many cards moved. A target folder that is gone or in another language's library moves none.
 */
export function moveCards(
  db: Db,
  ids: readonly string[],
  folderId: string | null,
  now: Date = new Date(),
): number {
  return db.transaction((tx) => {
    const target = folderId === null ? null : findActiveFolder(tx, folderId);
    if (folderId !== null && !target) throw new AppError('folder/not-found');
    const toMove: Card[] = [];
    for (const id of ids) {
      const card = findActiveCard(tx, id);
      if (!card || card.folderId === folderId) continue;
      if (target && target.language !== card.language) throw new AppError('folder/not-found');
      if (!toMove.some((c) => c.id === id)) toMove.push(card);
    }
    if (toMove.length === 0) return 0;
    // They arrive on top of the new list, in the order they had before.
    toMove.sort(compareCardOrder);
    const top = positionAboveAll(tx, folderId, toMove[0].language) + 1;
    let moved = 0;
    toMove.forEach((card, i) => {
      moved += setActiveCardFolder(tx, card.id, folderId, top - toMove.length + i, now);
    });
    return moved;
  });
}

/**
 * Soft-deletes several cards at once (all or nothing; rows and progress kept for sync and
 * undo). Cards already deleted are skipped. Returns how many were deleted.
 */
export function deleteCards(db: Db, ids: readonly string[], now: Date = new Date()): number {
  return db.transaction((tx) => {
    let deleted = 0;
    for (const id of ids) deleted += softDeleteCard(tx, id, now);
    return deleted;
  });
}

/** Display order of cards in one list: position, then newest first (as the list query sorts). */
function compareCardOrder(a: Card, b: Card): number {
  if (a.position !== b.position) return a.position - b.position;
  if (a.createdAt.getTime() !== b.createdAt.getTime()) {
    return b.createdAt.getTime() - a.createdAt.getTime();
  }
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** A position that puts a card above every card in the list (0 in an empty list). */
function positionAboveAll(db: DbOrTx, folderId: string | null, language: LearningLanguage) {
  const top = topCardPosition(db, folderId, language);
  return top === null ? 0 : top - 1;
}

/** A position strictly between two neighbours (either may be missing), or null if none fits. */
function positionBetween(before: number | undefined, after: number | undefined): number | null {
  if (before === undefined) return after === undefined ? 0 : after - 1;
  if (after === undefined) return before + 1;
  const middle = (before + after) / 2;
  return before < middle && middle < after ? middle : null;
}

/**
 * Puts a card at `toIndex` in its own list (folder or Inbox; clamped to the list). Usually only
 * that card changes: it takes a position halfway between its new neighbours. When there is no
 * room (cards never reordered all share 0), the list is numbered 0, 1, 2… first, in its
 * current order. Order is display only: content and learning progress never change. Returns
 * false when the card was already there.
 */
export function moveCardTo(db: Db, id: string, toIndex: number, now: Date = new Date()): boolean {
  return db.transaction((tx) => {
    const card = findActiveCard(tx, id);
    if (!card) throw new AppError('card/not-found');
    const list = listActiveCards(tx, card.folderId, card.language);
    const from = list.findIndex((c) => c.id === id);
    const to = Math.max(0, Math.min(Math.trunc(toIndex), list.length - 1));
    if (from === to) return false;

    const others = list.filter((c) => c.id !== id);
    let position = positionBetween(others[to - 1]?.position, others[to]?.position);
    if (position === null) {
      others.forEach((c, i) => {
        if (c.position !== i) setCardPosition(tx, c.id, i, now);
      });
      position = positionBetween(to - 1, to < others.length ? to : undefined)!;
    }
    setCardPosition(tx, id, position, now);
    return true;
  });
}
