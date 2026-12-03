// Hooks that let screens change cards. Rules live in cardService; these only pass the app's
// database and the current time.
import { useCallback } from 'react';

import { db } from '@/db/client';

import {
  createCard,
  deleteCard,
  getCard,
  moveCard,
  updateCard,
  type CardContentInput,
  type NewCardInput,
} from './cardService';

/** Saves a new card (Inbox unless a folder is given). Throws AppError on invalid input. */
export function useCreateCard() {
  return useCallback((input: NewCardInput) => createCard(db, input, new Date()), []);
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

/** Soft-deletes a card (it disappears from every list). */
export function useDeleteCard() {
  return useCallback((id: string) => deleteCard(db, id, new Date()), []);
}
