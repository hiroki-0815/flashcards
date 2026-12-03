import { useLiveQuery } from 'drizzle-orm/expo-sqlite';

import { db } from '@/db/client';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';

import { activeCardsQuery, type Card } from './cardRepository';

/**
 * Live list of a folder's cards (null = the Inbox) in the language being learned, newest
 * first; updates on any card change.
 */
export function useFolderCards(folderId: string | null): Card[] {
  const language = useLearningLanguage();
  const { data } = useLiveQuery(activeCardsQuery(db, folderId, language), [folderId, language]);
  return data;
}
