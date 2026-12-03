import { useLiveQuery } from 'drizzle-orm/expo-sqlite';

import { db } from '@/db/client';

import { activeCardQuery, type Card } from './cardRepository';

export type CardState =
  { status: 'loading' } | { status: 'found'; card: Card } | { status: 'missing' };

/** Live view of one card: re-renders after edits; 'missing' once it is deleted or never existed. */
export function useCard(id: string): CardState {
  const { data, updatedAt } = useLiveQuery(activeCardQuery(db, id), [id]);
  if (!updatedAt) return { status: 'loading' };
  const card = data[0];
  return card ? { status: 'found', card } : { status: 'missing' };
}
