import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { fromDayKey, type DayKey } from '../goalPlan';

/** Formats a goal day in the app's language: "Fri, Dec 18" / "12月18日(金)". */
export function useFormatDay() {
  const { i18n } = useTranslation();
  return useCallback(
    (key: DayKey) =>
      fromDayKey(key)?.toLocaleDateString(i18n.language, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }) ?? key,
    [i18n.language],
  );
}
