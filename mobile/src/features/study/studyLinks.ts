import { router } from 'expo-router';

/** The `folder` link value for the Inbox (it has no folder id). */
export const INBOX_PARAM = 'inbox';

/** Opens a study session: the whole library, or one folder (null = the Inbox). */
export function openStudy(folderId?: string | null) {
  if (folderId === undefined) router.push('/study/session');
  else router.push({ pathname: '/study/session', params: { folder: folderId ?? INBOX_PARAM } });
}
