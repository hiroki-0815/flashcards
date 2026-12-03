import { useLiveQuery } from 'drizzle-orm/expo-sqlite';

import { db } from '@/db/client';

import { activeCardsQuery, type Card } from './cardRepository';

/** Live list of a folder's cards (null = Inbox), newest first; updates on any card change. */
export function useFolderCards(folderId: string | null): Card[] {
  const { data } = useLiveQuery(activeCardsQuery(db, folderId), [folderId]);
  return data;
}
