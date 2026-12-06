// What the goal form and the Study Coach offer to pick from.

/** Deadline presets: the goal's length in days, today included. */
export const DEADLINE_PRESETS = [
  { days: 7, label: 'goals.oneWeek' },
  { days: 14, label: 'goals.twoWeeks' },
  { days: 30, label: 'goals.oneMonth' },
] as const;

/** Reminder times the learner can pick (local time). */
export const TIME_CHOICES = ['07:00', '07:30', '08:00', '12:00', '18:00', '18:30', '21:00'];

/** Minutes a day the learner can pick (null = no limit). */
export const MINUTE_CHOICES = [null, 5, 10, 15, 20, 30, 45, 60] as const;

/**
 * The daily time to recommend for a plan whose busiest day needs `needed` minutes: the smallest
 * choice that fits (at least the first). Null above an hour (the longest choice): the app never
 * recommends more than that; a learner who has more time can still type it.
 */
export function recommendedMinutes(needed: number): number | null {
  return MINUTE_CHOICES.find((m) => m !== null && m >= needed) ?? null;
}

/**
 * A plan that needs more than this many times the learner's minutes on its busiest day is
 * severely unrealistic (said plainly, with a pace that fits recommended); up to it, a bit tight.
 */
export const SEVERE_RATIO = 1.5;
export const isSevere = (needed: number, minutes: number) => needed > minutes * SEVERE_RATIO;
