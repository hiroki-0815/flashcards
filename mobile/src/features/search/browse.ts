// Filtering and sorting the library for the Search tab. Pure: no database or React.
import { isMemoryEstablished } from '@/features/study/memory';
import { searchKey } from '@/lib/text';

import { matchCards, type Searchable } from './matchCards';

/**
 * Status filters: every word is in exactly one of new (never studied), learning (studied, memory
 * not established yet, or no longer) and established ("memory established", study/memory.ts).
 */
export const STATUS_FILTERS = ['all', 'new', 'learning', 'established'] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

/** 'relevance' only applies while there is a query. */
export const SORTS = ['relevance', 'newest', 'oldest', 'alphabetical', 'forgotten'] as const;
export type Sort = (typeof SORTS)[number];

/** 'all', a folder id, or null for the Inbox. */
export type FolderFilter = 'all' | string | null;

export type BrowseItem = Searchable & {
  folderId: string | null;
  /** ts-fsrs state: 0 New, 1 Learning, 2 Review (long-term), 3 Relearning. */
  state: number;
  /** FSRS memory stability (days) and the last answer, for "memory established". */
  stability: number;
  lastReview: Date | null;
  due: Date;
  /** Times forgotten after being learned. */
  lapses: number;
};

export type BrowseOptions = {
  query: string;
  status: StatusFilter;
  folder: FolderFilter;
  /** null = automatic: best match while searching, newest otherwise. */
  sort: Sort | null;
};

/** The sort actually used for these options. */
export function effectiveSort({ query, sort }: Pick<BrowseOptions, 'query' | 'sort'>): Sort {
  const searching = query.trim() !== '';
  if (sort === null || (sort === 'relevance' && !searching))
    return searching ? 'relevance' : 'newest';
  return sort;
}

/** Whether a list should show at all: something typed or some filter chosen. */
export function isBrowsing({ query, status, folder }: BrowseOptions): boolean {
  return query.trim() !== '' || status !== 'all' || folder !== 'all';
}

function matchesStatus(item: BrowseItem, status: StatusFilter, now: Date): boolean {
  switch (status) {
    case 'all':
      return true;
    case 'new':
      return item.state === 0;
    case 'learning':
      return item.state !== 0 && !isMemoryEstablished(item, now);
    case 'established':
      return isMemoryEstablished(item, now);
  }
}

// Japanese order for kana (あいうえお) and natural order for Latin letters and numbers.
const collator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });
const sortName = (item: BrowseItem) => searchKey(item.reading || item.term);
const newestFirst = (a: BrowseItem, b: BrowseItem) =>
  b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : 1);

const COMPARE: Record<Exclude<Sort, 'relevance'>, (a: BrowseItem, b: BrowseItem) => number> = {
  newest: newestFirst,
  oldest: (a, b) => -newestFirst(a, b),
  alphabetical: (a, b) => collator.compare(sortName(a), sortName(b)) || newestFirst(a, b),
  forgotten: (a, b) => b.lapses - a.lapses || newestFirst(a, b),
};

/** The cards to list for the options, in order. Nothing while not browsing. */
export function browse<T extends BrowseItem>(
  items: readonly T[],
  options: BrowseOptions,
  now: Date,
  /** The chosen folder and its subfolders (a folder lists everything below it). */
  inFolder: ReadonlySet<string> = new Set(
    typeof options.folder === 'string' ? [options.folder] : [],
  ),
): T[] {
  if (!isBrowsing(options)) return [];
  const filtered = items.filter(
    (item) =>
      matchesStatus(item, options.status, now) &&
      (options.folder === 'all' ||
        (options.folder === null
          ? item.folderId === null
          : item.folderId !== null && inFolder.has(item.folderId))),
  );
  const sort = effectiveSort(options);
  if (options.query.trim() !== '') {
    const matched = matchCards(filtered, options.query); // best match first
    return sort === 'relevance' ? matched : [...matched].sort(COMPARE[sort]);
  }
  return [...filtered].sort(COMPARE[sort as Exclude<Sort, 'relevance'>]);
}
