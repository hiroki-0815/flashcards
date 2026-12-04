import { router } from 'expo-router';

import type { StudyMode, StudyScope } from './useStudyCards';

/** The `folder` link value for the Inbox (it has no folder id). */
export const INBOX_PARAM = 'inbox';
/** The `mode` link value for practicing every card instead of today's. */
export const PRACTICE_PARAM = 'all';

function sessionLink(folderId: string | null | undefined, mode: StudyMode) {
  const params: Record<string, string> = {};
  if (folderId !== undefined) params.folder = folderId ?? INBOX_PARAM;
  if (mode === 'all') params.mode = PRACTICE_PARAM;
  return { pathname: '/study/session' as const, params };
}

/** Opens a study session: the whole library, or one folder (null = the Inbox). */
export function openStudy(folderId?: string | null, mode: StudyMode = 'due') {
  router.push(sessionLink(folderId, mode));
}

/** From a session with nothing due: practice every card of the same scope instead. */
export function switchToPractice(scope: StudyScope) {
  router.replace(sessionLink(scope.kind === 'library' ? undefined : scope.folderId, 'all'));
}

/** Continues an interrupted session where it stopped. */
export function resumeStudy(sessionId: string) {
  router.push({ pathname: '/study/session', params: { resume: sessionId } });
}

/** Reads a session link's params back into what to study. */
export function parseStudyParams(params: { folder?: string; mode?: string; resume?: string }): {
  scope: StudyScope;
  mode: StudyMode;
  resumeId?: string;
} {
  return {
    resumeId: params.resume || undefined,
    scope:
      params.folder === undefined
        ? { kind: 'library' }
        : { kind: 'folder', folderId: params.folder === INBOX_PARAM ? null : params.folder },
    mode: params.mode === PRACTICE_PARAM ? 'all' : 'due',
  };
}
