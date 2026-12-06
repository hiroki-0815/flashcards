// Study reminders for a goal (Phase 7B P8). Pure: which local notifications to schedule.
// Only at times the learner chose, only on days with something to study, never after the
// deadline, and none for a paused goal. Texts are made elsewhere (i18n).
import { addDays, fromDayKey, toDayKey, type DayKey } from './goalPlan';
import type { WorkloadForecast } from './workload';

/** Reminders are planned this many days ahead (today included) and rescheduled often. */
export const REMINDER_DAYS = 7;
/** At most this many reminder times a day. */
export const MAX_REMINDER_TIMES = 3;
/** Every reminder id starts with this, so ours can be replaced without touching others. */
export const REMINDER_ID_PREFIX = 'study-reminder:';

export type PlannedReminder = {
  id: string;
  at: Date;
  day: DayKey;
  newCards: number;
  /** Reviews that day (on today including the overdue catch-up). */
  reviews: number;
  minutes: number;
};

/** The moment of `time` ('HH:MM', local) on `day`. */
export function reminderMoment(day: DayKey, time: string): Date {
  const at = fromDayKey(day)!;
  const [hours, minutes] = time.split(':').map(Number);
  at.setHours(hours, minutes, 0, 0);
  return at;
}

/**
 * The reminders to schedule from `now`: each chosen time on each of the next days up to the
 * deadline that has new cards or reviews, still in the future.
 */
export function planReminders(input: {
  now: Date;
  active: boolean;
  /** No reminders after it; null: no deadline (an adaptive goal). */
  deadline: DayKey | null;
  times: readonly string[];
  forecast: WorkloadForecast;
}): PlannedReminder[] {
  const { now, forecast } = input;
  if (!input.active || input.times.length === 0) return [];
  const today = toDayKey(now);
  const byDay = new Map(forecast.days.map((d, i) => [d.day, { d, i }]));
  const reminders: PlannedReminder[] = [];

  for (let n = 0; n < REMINDER_DAYS; n++) {
    const day = addDays(today, n);
    if (input.deadline !== null && day > input.deadline) break;
    const entry = byDay.get(day);
    if (!entry) continue;
    const { d, i } = entry;
    const reviews = d.reviews + (i === 0 ? forecast.overdue.reviews : 0);
    const minutes = d.minutes + (i === 0 ? forecast.overdue.minutes : 0);
    if (d.newCards === 0 && reviews === 0) continue; // nothing to study: no reminder
    for (const time of [...new Set(input.times)].sort().slice(0, MAX_REMINDER_TIMES)) {
      const at = reminderMoment(day, time);
      if (at <= now) continue;
      reminders.push({
        id: `${REMINDER_ID_PREFIX}${day}T${time}`,
        at,
        day,
        newCards: d.newCards,
        reviews,
        minutes,
      });
    }
  }
  return reminders;
}
