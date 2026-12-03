import { useLiveQuery } from 'drizzle-orm/expo-sqlite';

import { db } from '@/db/client';

import { inboxCardCountQuery } from './cardRepository';

/** Live number of cards in the Inbox; updates whenever cards are added or deleted. */
export function useInboxCount(): number {
  const { data } = useLiveQuery(inboxCardCountQuery(db));
  return data[0]?.value ?? 0;
}
