// Study Coach chat pacing: the coach "types" each line, but never makes the learner wait long.
import { MAX_TYPING_MS, MIN_TYPING_MS, revealSteps, typingDelay } from './coachPacing';

test('a short line still shows the typing dots for a moment', () => {
  expect(typingDelay('OK')).toBe(MIN_TYPING_MS);
  expect(typingDelay('')).toBe(MIN_TYPING_MS);
});

test('longer lines take longer, up to a limit', () => {
  const short = typingDelay('Got it: 駅.');
  const medium = typingDelay('How long can you study each day? Pick what fits your commute.');
  expect(medium).toBeGreaterThan(short);
  expect(typingDelay('x'.repeat(2000))).toBe(MAX_TYPING_MS);
});

test('Japanese is counted by characters, not bytes; spaces around the line do not count', () => {
  // 29 characters (12 + 17), each a 3-byte character in UTF-8.
  expect(typingDelay('一日何分学習できますか？通勤時間に合わせて選んでください。')).toBe(
    typingDelay('a'.repeat(29)),
  );
  expect(typingDelay('   Got it.   ')).toBe(typingDelay('Got it.'));
});

test("the conversation in order: the learner's answers at once, each coach line with a pause", () => {
  const steps = revealSteps([
    { id: 1, from: 'coach', texts: ['Hi!', 'Which folders?'] },
    { id: 2, from: 'learner' },
    { id: 3, from: 'coach', texts: ['Got it.'] },
  ]);
  expect(steps).toEqual([
    { kind: 'line', entryId: 1, line: 0, delayMs: typingDelay('Hi!') },
    { kind: 'line', entryId: 1, line: 1, delayMs: typingDelay('Which folders?') },
    { kind: 'learner', entryId: 2 },
    { kind: 'line', entryId: 3, line: 0, delayMs: typingDelay('Got it.') },
  ]);
});
