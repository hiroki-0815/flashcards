// Study streaks: days in a row with at least one answer, in the phone's time zone. Pure.

/** A local calendar day as a sortable number (e.g. 20261204). */
export function localDayKey(date: Date): number {
  return date.getFullYear() * 10_000 + (date.getMonth() + 1) * 100 + date.getDate();
}

function previousDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(12, 0, 0, 0); // noon: stepping back a day is safe across daylight saving
  d.setDate(d.getDate() - 1);
  return d;
}

/**
 * How many days in a row ending today, or yesterday if today has no answer yet (the streak
 * is still alive until today is over), had at least one answer.
 */
export function currentStreak(answerTimes: readonly Date[], now: Date): number {
  const days = new Set(answerTimes.map(localDayKey));
  let day = days.has(localDayKey(now)) ? now : previousDay(now);
  let streak = 0;
  while (days.has(localDayKey(day))) {
    streak++;
    day = previousDay(day);
  }
  return streak;
}
