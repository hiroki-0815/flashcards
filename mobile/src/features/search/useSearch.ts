import { db } from '@/db/client';
import { useLiveRead } from '@/db/useLiveRead';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';

import { searchCards } from './searchService';

/** Results for `query`, updating live as cards and folders change. */
export function useSearch(query: string) {
  const language = useLearningLanguage();
  return useLiveRead(
    () => searchCards(db, language, query),
    ['cards', 'folders'],
    `${language}\n${query}`,
  );
}
