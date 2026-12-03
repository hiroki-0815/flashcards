import { useCallback } from 'react';

import { db } from '@/db/client';

import { deleteCard, getCard, updateCard, type CardContentInput } from './cardService';

/** The card as it is right now (read once, e.g. to fill the edit form). */
export function useCardSnapshot(id: string) {
  return useCallback(() => getCard(db, id), [id]);
}

/** Saves edited content; learning progress and folder are never touched. Throws AppError. */
export function useUpdateCard(id: string) {
  return useCallback((input: CardContentInput) => updateCard(db, id, input, new Date()), [id]);
}

/** Soft-deletes a card (it disappears from every list). */
export function useDeleteCard() {
  return useCallback((id: string) => deleteCard(db, id, new Date()), []);
}
