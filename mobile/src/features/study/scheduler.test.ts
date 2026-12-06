// Task 4.2: spaced repetition rules (FSRS). Expectations come from what spaced repetition
// must do for a learner, not from the library's output.
import { GRADES, nextDueDates, predictRecall, review, type Progress } from './scheduler';

const NOW = new Date(Date.UTC(2026, 11, 3, 8, 0));
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const later = (from: Date, ms: number) => new Date(from.getTime() + ms);

/** A never-studied card, as a new card's review_states row (due at once). */
const newCard = (): Progress => ({
  due: NOW,
  stability: 0,
  difficulty: 0,
  scheduledDays: 0,
  learningSteps: 0,
  reps: 0,
  lapses: 0,
  state: 0,
  lastReview: null,
});

/** Answers in sequence, each when the card is due (as a diligent learner would). */
function answerOnTime(grades: (typeof GRADES)[number][], start = newCard()) {
  let progress = start;
  let now = NOW;
  for (const grade of grades) {
    now = progress.due > now ? progress.due : now;
    progress = review(progress, grade, now).progress;
  }
  return { progress, now };
}

const daysUntilDue = (p: Progress, from: Date) => (p.due.getTime() - from.getTime()) / DAY;

describe('answering a new card', () => {
  test('every answer counts as one try and records when it happened', () => {
    for (const grade of GRADES) {
      const { progress } = review(newCard(), grade, NOW);
      expect(progress.reps).toBe(1);
      expect(progress.lastReview).toEqual(NOW);
    }
  });

  test('"Again" brings it back within minutes, the same session', () => {
    const { progress } = review(newCard(), 'again', NOW);
    expect(progress.due.getTime()).toBeGreaterThan(NOW.getTime());
    expect(progress.due.getTime()).toBeLessThanOrEqual(later(NOW, 10 * MINUTE).getTime());
  });

  test('"Easy" sends it away for at least a day', () => {
    const { progress } = review(newCard(), 'easy', NOW);
    expect(daysUntilDue(progress, NOW)).toBeGreaterThanOrEqual(1);
    expect(progress.state).toBe(2); // Review
  });

  test('a new card is not "forgotten": no lapse on its first Again', () => {
    expect(review(newCard(), 'again', NOW).progress.lapses).toBe(0);
  });
});

describe('the order of answers', () => {
  test('a better answer never brings the card back sooner (new card)', () => {
    const due = nextDueDates(newCard(), NOW);
    expect(due.again.getTime()).toBeLessThanOrEqual(due.hard.getTime());
    expect(due.hard.getTime()).toBeLessThanOrEqual(due.good.getTime());
    expect(due.good.getTime()).toBeLessThanOrEqual(due.easy.getTime());
    expect(due.again.getTime()).toBeLessThan(due.easy.getTime());
  });

  test('a better answer never brings the card back sooner (well-known card)', () => {
    const { progress, now } = answerOnTime(['good', 'good', 'good', 'good']);
    const due = nextDueDates(progress, now);
    expect(due.again.getTime()).toBeLessThan(due.hard.getTime());
    expect(due.hard.getTime()).toBeLessThan(due.good.getTime());
    expect(due.good.getTime()).toBeLessThan(due.easy.getTime());
  });
});

describe('over time', () => {
  test('remembering it again and again spaces it out further each time', () => {
    let progress = answerOnTime(['good', 'good']).progress;
    let previousGap = 0;
    for (let i = 0; i < 4; i++) {
      const now = progress.due;
      progress = review(progress, 'good', now).progress;
      const gap = daysUntilDue(progress, now);
      expect(gap).toBeGreaterThan(previousGap);
      previousGap = gap;
    }
    expect(previousGap).toBeGreaterThan(7);
  });

  test('forgetting a learned card counts a lapse and brings it back soon', () => {
    const learned = answerOnTime(['good', 'good', 'good']).progress;
    expect(learned.state).toBe(2); // Review
    const now = learned.due;
    const { progress } = review(learned, 'again', now);
    expect(progress.lapses).toBe(learned.lapses + 1);
    expect(progress.state).toBe(3); // Relearning
    expect(daysUntilDue(progress, now)).toBeLessThan(1);
  });

  test('tries keep counting across every answer, including Again', () => {
    const { progress } = answerOnTime(['good', 'again', 'hard', 'good', 'again', 'easy']);
    expect(progress.reps).toBe(6);
  });

  test('a card studied late (overdue) still gets a future due date', () => {
    const learned = answerOnTime(['good', 'good', 'good']).progress;
    const muchLater = later(learned.due, 30 * DAY);
    const { progress } = review(learned, 'good', muchLater);
    expect(progress.due.getTime()).toBeGreaterThan(muchLater.getTime());
  });
});

describe('safety', () => {
  test('reviewing does not change the progress it was given', () => {
    const before = newCard();
    const copy = structuredClone(before);
    review(before, 'good', NOW);
    nextDueDates(before, NOW);
    expect(before).toEqual(copy);
  });

  test('the same answer at the same time always gives the same result (no randomness)', () => {
    const learned = answerOnTime(['good', 'good', 'good']).progress;
    const a = review(learned, 'good', learned.due).progress;
    const b = review(learned, 'good', learned.due).progress;
    expect(a).toEqual(b);
  });

  test('the record keeps the answer and the state before it', () => {
    const learned = answerOnTime(['good', 'good', 'good']).progress;
    const { record, progress } = review(learned, 'again', learned.due);
    expect(record).toMatchObject({
      grade: 'again',
      stateBefore: 2,
      dueBefore: learned.due,
      reviewedAt: learned.due,
      stability: progress.stability,
      difficulty: progress.difficulty,
    });
  });

  test('progress values stay valid numbers through a long, mixed history', () => {
    const grades = Array.from({ length: 60 }, (_, i) => GRADES[(i * 7) % 4]);
    const { progress } = answerOnTime(grades);
    for (const value of [progress.stability, progress.difficulty, progress.scheduledDays]) {
      expect(Number.isFinite(value)).toBe(true);
    }
    expect(progress.difficulty).toBeGreaterThanOrEqual(1);
    expect(progress.difficulty).toBeLessThanOrEqual(10);
    expect([0, 1, 2, 3]).toContain(progress.state);
  });
});

describe('when the phone clock goes backwards (time zone travel, manual change)', () => {
  test('answering a card "before" its last answer still works and moves it on', () => {
    const learned = answerOnTime(['good', 'good', 'good']).progress;
    const lastReview = learned.lastReview!;
    const earlier = later(lastReview, -3 * DAY); // e.g. flew west, or the clock was reset
    const { progress } = review(learned, 'good', earlier);
    expect(progress.reps).toBe(learned.reps + 1);
    expect(progress.due.getTime()).toBeGreaterThan(earlier.getTime());
    expect(Number.isFinite(progress.stability)).toBe(true);
  });

  test('"Again" with the clock behind still counts as forgetting', () => {
    const learned = answerOnTime(['good', 'good', 'good']).progress;
    const { progress } = review(learned, 'again', later(learned.lastReview!, -12 * 60 * MINUTE));
    expect(progress.lapses).toBe(learned.lapses + 1);
  });
});

describe('memory target (desired retention, Phase 7B P2)', () => {
  /** A card answered Good a few times on time, then the gap the next Good would give. */
  const gapAfterGood = (retention: number) => {
    let progress = newCard();
    let now = NOW;
    for (let i = 0; i < 4; i++) {
      now = progress.due > now ? progress.due : now;
      progress = review(progress, 'good', now, retention).progress;
    }
    return progress.due.getTime() - now.getTime();
  };

  test('a higher target brings a learned card back sooner', () => {
    expect(gapAfterGood(0.95)).toBeLessThan(gapAfterGood(0.9));
  });

  test('without a target the standard 90 % is used', () => {
    const { progress } = answerOnTime(['good', 'good']);
    expect(review(progress, 'good', progress.due).progress.due).toEqual(
      review(progress, 'good', progress.due, 0.9).progress.due,
    );
  });

  test('due-date previews follow the target', () => {
    const { progress } = answerOnTime(['good', 'good', 'good']);
    const standard = nextDueDates(progress, progress.due, 0.9);
    const high = nextDueDates(progress, progress.due, 0.95);
    expect(high.good.getTime()).toBeLessThan(standard.good.getTime());
    expect(high.easy.getTime()).toBeLessThan(standard.easy.getTime());
  });
});

describe('predicted recall and early reviews (Phase 7B P5)', () => {
  /** A card learned with Good answers until its interval is at least a week. */
  function learned() {
    let { progress, now } = answerOnTime(['good', 'good', 'good']);
    while (progress.due.getTime() - now.getTime() < 7 * DAY) {
      ({ progress, now } = answerOnTime(['good'], progress));
    }
    return { progress, answeredAt: progress.lastReview! };
  }

  test('a never-studied card has no recall', () => {
    expect(predictRecall(newCard(), NOW)).toBe(0);
  });

  test('recall is near certain right after an answer, falls over time, and is about the target when due', () => {
    const { progress, answeredAt } = learned();
    const halfway = new Date((answeredAt.getTime() + progress.due.getTime()) / 2);
    const right = predictRecall(progress, later(answeredAt, MINUTE));
    const mid = predictRecall(progress, halfway);
    const atDue = predictRecall(progress, progress.due);
    expect(right).toBeGreaterThan(0.99);
    expect(mid).toBeLessThan(right);
    expect(atDue).toBeLessThan(mid);
    expect(atDue).toBeGreaterThan(0.87);
    expect(atDue).toBeLessThan(0.93);
    expect(predictRecall(progress, later(progress.due, 60 * DAY))).toBeLessThan(atDue);
  });

  test('an early review (Good at half the interval) keeps stability and makes recall later higher', () => {
    const { progress, answeredAt } = learned();
    const halfway = new Date((answeredAt.getTime() + progress.due.getTime()) / 2);
    const early = review(progress, 'good', halfway).progress;
    expect(early.stability).toBeGreaterThanOrEqual(progress.stability);
    expect(early.due.getTime()).toBeGreaterThan(halfway.getTime());
    expect(early.lapses).toBe(progress.lapses);
    expect(predictRecall(early, progress.due)).toBeGreaterThan(
      predictRecall(progress, progress.due),
    );
  });

  test('an early review gains less than one on time (spacing still matters)', () => {
    const { progress, answeredAt } = learned();
    const halfway = new Date((answeredAt.getTime() + progress.due.getTime()) / 2);
    const early = review(progress, 'good', halfway).progress;
    const onTime = review(progress, 'good', progress.due).progress;
    expect(early.stability).toBeLessThan(onTime.stability);
  });
});
