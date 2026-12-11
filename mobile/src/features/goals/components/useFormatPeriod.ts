import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { fromDayKey, type DayKey } from '../goalPlan';

export type PeriodRange = { likely: DayKey; late: DayKey | null };

/**
 * A period by month (P4b: all-word periods are month-level): "Aug–Oct 2027" / 「2027年8月〜10月」;
 * one month when both days fall in it; the year left out when it is this year; an open end
 * (no late day) as `open` with the first month.
 */
export function formatPeriod(
  range: PeriodRange,
  language: string,
  thisYear: number,
  open: (month: string) => string,
): string {
  const from = fromDayKey(range.likely);
  const to = range.late ? fromDayKey(range.late) : null;
  if (!from) return range.likely;
  const ja = language.startsWith('ja');
  const monthName = (d: Date) =>
    ja ? `${d.getMonth() + 1}月` : d.toLocaleDateString('en', { month: 'short' });
  const withYear = (text: string, year: number) =>
    year === thisYear ? text : ja ? `${year}年${text}` : `${text} ${year}`;
  if (!to) return open(withYear(monthName(from), from.getFullYear()));
  const sameMonth = from.getFullYear() === to.getFullYear() && from.getMonth() === to.getMonth();
  if (sameMonth) return withYear(monthName(from), from.getFullYear());
  const dash = ja ? '〜' : '–';
  if (from.getFullYear() === to.getFullYear()) {
    const months = `${monthName(from)}${dash}${monthName(to)}`;
    // 「2027年8月〜10月」: the year once, before both months.
    return withYear(months, from.getFullYear());
  }
  return `${withYear(monthName(from), from.getFullYear())}${dash}${withYear(monthName(to), to.getFullYear())}`;
}

/** formatPeriod in the app's language, this year from `today`. */
export function useFormatPeriod(today: DayKey) {
  const { t, i18n } = useTranslation();
  return useCallback(
    (range: PeriodRange) =>
      formatPeriod(range, i18n.language, Number(today.slice(0, 4)), (month) =>
        t('goals.periodOpen', { month }),
      ),
    [t, i18n.language, today],
  );
}
