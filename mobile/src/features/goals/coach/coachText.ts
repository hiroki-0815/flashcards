// Study Coach (C1): turns the coach's lines (template key + values) into text. Dates are shown
// in the app's format, lists of times joined in the app's language.
import type { TFunction } from 'i18next';

import type { DayKey } from '../goalPlan';
import type { CoachLine } from './coachState';

/** Values named `date` are days; `times` are lists. */
export function coachText(
  line: CoachLine,
  t: TFunction,
  formatDay: (day: DayKey) => string,
): string {
  const values: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(line.params ?? {})) {
    if (Array.isArray(value)) values[name] = value.join(t('coach.listSeparator'));
    else if (name === 'date' && typeof value === 'string') values[name] = formatDay(value);
    else values[name] = value;
  }
  // Keys are checked by the coach tests (every key renders in both languages).
  return t(`coach.${line.key}` as never, values);
}
