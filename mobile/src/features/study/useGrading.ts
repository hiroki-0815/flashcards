import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { db } from '@/db/client';
import { useLiveRead } from '@/db/useLiveRead';
import { isAppError } from '@/lib/errors';
import { showToast } from '@/lib/toast';

import { getProgress, gradeCard } from './reviewService';
import type { ReviewGrade } from './scheduler';

/** Saves an answer. If the card was deleted meanwhile, says so; the session goes on. */
export function useGradeCard() {
  const { t } = useTranslation();
  return useCallback(
    (cardId: string, grade: ReviewGrade) => {
      try {
        gradeCard(db, cardId, grade, new Date());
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
