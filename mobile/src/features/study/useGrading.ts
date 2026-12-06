import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { db } from '@/db/client';
import { useLiveRead } from '@/db/useLiveRead';
import { now } from '@/lib/clock';
import { isAppError } from '@/lib/errors';
import { showToast } from '@/lib/toast';

import { getLastGrades, getProgress, gradeCard } from './reviewService';
import type { ReviewGrade } from './scheduler';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';

/** Saves an answer. If the card was deleted meanwhile, says so; the session goes on. */
export function useGradeCard() {
  const { t } = useTranslation();
  return useCallback(
    (cardId: string, grade: ReviewGrade, sessionId: string | null = null) => {
      try {
        gradeCard(db, cardId, grade, now(), sessionId);
      } catch (e) {
        showToast(isAppError(e) ? t(`errors.${e.code}`) : t('common.unexpectedError'));
      }
    },
    [t],
  );
}

/** A card's learning progress, live (e.g. tries and next review on the card screen). */
export function useCardProgress(cardId: string) {
  return useLiveRead(() => getProgress(db, cardId), ['review_states'], cardId);
}

/** The last answer given to each card of the language being learned (live). */
export function useLastGrades() {
  const language = useLearningLanguage();
  return useLiveRead(() => getLastGrades(db, language), ['review_logs'], language);
}
