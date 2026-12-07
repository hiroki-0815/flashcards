// Study Coach (C1): turns the coach's lines (template key + values) into text. Dates are shown
// in the app's format, lists of times joined in the app's language.
import type { TFunction } from 'i18next';

import type { DayKey } from '../goalPlan';
import { OWN_PACE, type CoachChange, type CoachLine } from './coachState';

/** Values named `date` or `finish` are days; `times` are lists. */
export function coachText(
  line: CoachLine,
  t: TFunction,
  formatDay: (day: DayKey) => string,
): string {
  const values: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(line.params ?? {})) {
    if (Array.isArray(value)) values[name] = value.join(t('coach.listSeparator'));
    else if ((name === 'date' || name === 'finish') && typeof value === 'string')
      values[name] = formatDay(value);
    else values[name] = value;
  }
  // The AI's words (v5): already checked, with the engine's numbers filled in.
  if (line.key === 'aiReply') return String(values.text ?? '');
  // Keys are checked by the coach tests (every key renders in both languages).
  return t(`coach.${line.key}` as never, values);
}

/** How a learner's answer shows in the conversation: "駅 · Sun, Dec 20 · 10 min a day". */
export function answerLabel(
  change: CoachChange,
  t: TFunction,
  formatDay: (day: DayKey) => string,
  placeName: (id: string) => string,
): string {
  const parts: string[] = [];
  if (change.placeIds) parts.push(change.placeIds.map(placeName).join(t('coach.listSeparator')));
  if (change.deadline === OWN_PACE) parts.push(t('coach.answerOwnPace'));
  else if (change.deadline) parts.push(formatDay(change.deadline));
  if (change.minutes !== undefined) {
    parts.push(
      change.minutes === null
        ? t('coach.answerNoLimit')
        : t('coach.answerMinutes', { minutes: change.minutes }),
    );
  }
  if (change.journey) {
    parts.push(t('coach.answerJourney', { count: change.journey.words.length }));
  }
  if (change.reminderTimes) {
    parts.push(
      change.reminderTimes.length === 0
        ? t('coach.noReminders')
        : change.reminderTimes.join(t('coach.listSeparator')),
    );
  }
  return parts.join(' · ');
}
