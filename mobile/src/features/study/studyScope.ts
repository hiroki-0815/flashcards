// What a study session (or a goal) covers. Shared by the queue and goals.
import type { Db } from '@/db/types';
import { activeSubtreeIds } from '@/features/library/folderRepository';

import type { FolderFilter } from './studyQueueRepository';

/** The whole library, or one folder and its subfolders (folderId null = the Inbox). */
export type StudyScope = { kind: 'library' } | { kind: 'folder'; folderId: string | null };

/** A folder is studied with everything below it (3.2); null = the Inbox. */
export const scopeFolders = (db: Db, scope: StudyScope): FolderFilter =>
  scope.kind === 'library'
    ? undefined
    : scope.folderId === null
      ? null
      : activeSubtreeIds(db, scope.folderId);
