import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { fromDayKey, type DayKey } from '../goalPlan';

/**
 * Formats a goal day in the app's language: "Fri, Dec 18" / "12月18日(金)"; with `withYear`,
 * "Fri, Dec 18, 2027" / "2027年12月18日(金)" (for days a year or more apart, such as a chart's
 * ends, which would otherwise read as the same day).
 */
export function useFormatDay() {
  const { i18n } = useTranslation();
  return useCallback(
    (key: DayKey, withYear = false) =>
      fromDayKey(key)?.toLocaleDateString(i18n.language, {
        ...(withYear ? { year: 'numeric' as const } : {}),
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }) ?? key,
    [i18n.language],
  );
}
