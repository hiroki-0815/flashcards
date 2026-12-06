import { router } from 'expo-router';

import type { StudyScope } from './studyQueueService';

/** The `folder` link value for the Inbox (it has no folder id). */
export const INBOX_PARAM = 'inbox';

function sessionLink(folderId: string | null | undefined) {
  return {
    pathname: '/study/session' as const,
    params: folderId === undefined ? {} : { folder: folderId ?? INBOX_PARAM },
  };
}

/**
 * Opens a study session: today's list (no folder: due reviews and today's new words), or one
 * folder (null = the Inbox).
 */
export function openStudy(folderId?: string | null) {
  router.push(sessionLink(folderId));
}

/** Opens a study session in place of the current screen (it isn't kept to go back to). */
export function studyInstead(scope: StudyScope) {
  router.replace(sessionLink(scope.kind === 'library' ? undefined : scope.folderId));
}

/** After finishing: another round of the same cards, in a fresh order. */
export function studyAgain(scope: StudyScope) {
  studyInstead(scope);
}

/**
 * Extra practice after today's list: known words, weakest first. From a finished session it
 * replaces that session (`replace`); from Today it opens on top.
 */
export function openExtraPractice(replace = true) {
  const link = { pathname: '/study/session' as const, params: { extra: '1' } };
  if (replace) router.replace(link);
  else router.push(link);
}

/** Starts a goal's final check: one pass through its cards (Phase 7B P7). */
export function openFinalCheck(planId: string) {
  router.push({ pathname: '/study/session', params: { check: planId } });
}

/** Continues an interrupted session where it stopped. */
export function resumeStudy(sessionId: string) {
  router.push({ pathname: '/study/session', params: { resume: sessionId } });
}

/** Reads a session link's params back into what to study. */
export function parseStudyParams(params: {
  folder?: string;
  resume?: string;
  check?: string;
  extra?: string;
}): {
  scope: StudyScope;
  resumeId?: string;
  /** A goal's id: this session is its final check. */
  checkPlanId?: string;
  /** Extra practice (after today's list). */
  extra: boolean;
} {
  return {
    extra: params.extra === '1',
    resumeId: params.resume || undefined,
    checkPlanId: params.check || undefined,
    scope:
      params.folder === undefined
        ? { kind: 'library' }
        : { kind: 'folder', folderId: params.folder === INBOX_PARAM ? null : params.folder },
  };
}
