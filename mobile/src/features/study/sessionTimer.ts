// Time spent in a session, counted only while the app is open (on a train the phone goes
// in and out of the pocket). Pure: the caller passes the current time.

export type SessionTimer = {
  /** Time counted before the current running stretch. */
  elapsedMs: number;
  /** When the current running stretch began; null while paused. */
  runningSince: number | null;
};

export const startTimer = (elapsedMs: number, now: number): SessionTimer => ({
  elapsedMs,
  runningSince: now,
});

export function pauseTimer(timer: SessionTimer, now: number): SessionTimer {
  return timer.runningSince === null
    ? timer
    : { elapsedMs: elapsedOf(timer, now), runningSince: null };
}

export function resumeTimer(timer: SessionTimer, now: number): SessionTimer {
  return timer.runningSince === null ? { ...timer, runningSince: now } : timer;
}

export function elapsedOf(timer: SessionTimer, now: number): number {
  return (
    timer.elapsedMs + (timer.runningSince === null ? 0 : Math.max(0, now - timer.runningSince))
  );
}

/** Seconds left of a time limit (null = no limit), never below 0. */
export function secondsLeft(limitSec: number | null, elapsedMs: number): number | null {
  return limitSec === null ? null : Math.max(0, Math.ceil(limitSec - elapsedMs / 1000));
}

/** "4:05" */
export function formatClock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
