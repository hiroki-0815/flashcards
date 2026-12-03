import { useCallback } from 'react';

import { db } from '@/db/client';

import { createCard, type NewCardInput } from './cardService';

/** Saves a new card (Inbox unless a folder is given). Throws AppError on invalid input. */
export function useCreateCard() {
  return useCallback((input: NewCardInput) => createCard(db, input, new Date()), []);
}
