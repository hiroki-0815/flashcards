import { db } from '@/db/client';
import { useLiveRead } from '@/db/useLiveRead';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import { now } from '@/lib/clock';

import type { BrowseOptions } from './browse';
import { browseLibrary } from './searchService';

/** Cards for the query and filters, updating live as cards, folders and progress change. */
export function useSearch(options: BrowseOptions) {
  const language = useLearningLanguage();
  return useLiveRead(
    () => browseLibrary(db, language, options, now()),
    ['cards', 'folders', 'review_states'],
    [language, options.query, options.status, options.folder ?? 'inbox', options.sort].join('\n'),
  );
}
