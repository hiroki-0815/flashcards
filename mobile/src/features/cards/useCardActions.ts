// Hooks that let screens change cards. Rules live in cardService; these only pass the app's
// database and the current time.
import { useCallback } from 'react';

import { db } from '@/db/client';
import { useLiveRead } from '@/db/useLiveRead';
import type { LearningLanguage } from '@/lib/languages';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';

import {
  createCard,
  deleteCard,
  deleteCards,
  findDuplicateCards,
  getCard,
  moveCard,
  moveCardTo,
  moveCards,
  updateCard,
  type CardContentInput,
  type NewCardInput,
} from './cardService';

/** Saves a new card (Inbox unless a folder is given). Throws AppError on invalid input. */
/** Creates a card in the library of the language being learned. */
export function useCreateCard() {
  const language = useLearningLanguage();
  return useCallback(
    (input: Omit<NewCardInput, 'language'>) => createCard(db, { ...input, language }, new Date()),
    [language],
  );
}

/** The card as it is right now (read once, e.g. to fill the edit form). */
export function useCardSnapshot(id: string) {
  return useCallback(() => getCard(db, id), [id]);
}

/** Saves edited content; learning progress and folder are never touched. Throws AppError. */
export function useUpdateCard(id: string) {
  return useCallback((input: CardContentInput) => updateCard(db, id, input, new Date()), [id]);
}

/** Moves a card to a folder (null = Inbox); progress untouched. Throws AppError. */
export function useMoveCard() {
  return useCallback(
    (id: string, folderId: string | null) => moveCard(db, id, folderId, new Date()),
    [],
  );
}

/** Puts a card at a new place in its own list (display order only; progress untouched). */
export function useMoveCardTo() {
  return useCallback((id: string, toIndex: number) => moveCardTo(db, id, toIndex, new Date()), []);
}

/** Soft-deletes a card (it disappears from every list). */
export function useDeleteCard() {
  return useCallback((id: string) => deleteCard(db, id, new Date()), []);
}

/** Saved cards that look like the word being typed (live; the edited card left out). */
export function useDuplicateCards(
  language: LearningLanguage,
  term: string,
  reading: string,
  excludeId?: string,
) {
  return useLiveRead(
    () => findDuplicateCards(db, language, { term, reading }, excludeId),
    ['cards', 'folders'],
    [language, term, reading, excludeId ?? ''].join('\n'),
  );
}

/** Moves several cards together (null = Inbox); progress untouched. Returns how many moved. */
export function useMoveCards() {
  return useCallback(
    (ids: readonly string[], folderId: string | null) => moveCards(db, ids, folderId, new Date()),
    [],
  );
}

/** Soft-deletes several cards together. Returns how many were deleted. */
export function useDeleteCards() {
  return useCallback((ids: readonly string[]) => deleteCards(db, ids, new Date()), []);
}
