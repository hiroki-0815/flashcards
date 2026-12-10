// One per-word memorization criterion everywhere (P4b): the history check ("memorized at least
// once", completion), the current check (study/memory.ts: Review stage, stability ≥ 21 days,
// recall now ≥ 85%) and the forecast's input agree. Right after an answer recall is 100%, so an
// answer that left the word meeting stage and stability met all three criteria at that moment.
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { isMemoryEstablished } from '@/features/study/memory';
import { getProgress, gradeCard } from '@/features/study/reviewService';

import { countMemorizedOnce } from './completionService';
import { listAnswerStages, listStartedProgress } from './goalRepository';
import { memorizedOnce } from './memorizedOnce';
import { memorizationInput } from './memorizationService';

const DAY = 86_400_000;
const START = new Date(2026, 6, 1, 9, 0);

let db: Db;
let folder: string;
beforeEach(async () => {
  ({ db } = await createTestDrizzle());
  folder = createFolder(db, '駅', START).id;
});

/** A small deterministic generator, so a failure can be replayed. */
const random = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

test('after every answer, the history check equals "some answer left it memorized" (all three criteria)', () => {
  const next = random(11);
  const ids = Array.from(
    { length: 12 },
    (_, i) => createCard(db, { term: `語${i}`, folderId: folder }, START).id,
  );
  const reached = new Set<string>();
  let checked = 0;
  let forgottenAfter = 0;
  for (const [w, id] of ids.entries()) {
    let now = new Date(START.getTime() + w * 60_000);
    const answers = 2 + Math.floor(next() * 13);
    for (let step = 0; step < answers; step++) {
      // Mostly on time, sometimes early, sometimes late; mostly "good", sometimes forgotten.
      const r = next();
      const grade = r < 0.15 ? 'again' : r < 0.25 ? 'hard' : r < 0.9 ? 'good' : 'easy';
      if (grade === 'again' && reached.has(id)) forgottenAfter++;
      gradeCard(db, id, grade, now);
      const after = getProgress(db, id, now);
      if (isMemoryEstablished(after, now)) reached.add(id);
      const once = memorizedOnce(listAnswerStages(db, 'ja'), listStartedProgress(db, 'ja'));
      expect([...once].sort()).toEqual([...reached].sort());
      checked++;
      const wait = after.due.getTime() - now.getTime();
      now = new Date(now.getTime() + Math.max(60_000, wait * (0.5 + next() * 1.5)));
    }
  }
  expect(checked).toBeGreaterThan(60);
  // The sequences cover words memorized, words never memorized, and forgetting after memorizing.
  expect(reached.size).toBeGreaterThan(0);
  expect(reached.size).toBeLessThan(ids.length);
  expect(forgottenAfter).toBeGreaterThan(0);
});

test('a word memorized now is memorized once; the forecast starts it as memorized once too', () => {
  const [a, b, c] = ['駅', '電車', '切符'].map(
    (term) => createCard(db, { term, folderId: folder }, START).id,
  );
  // a: memorized, then forgotten; b: memorized now; c: started only.
  let now = START;
  for (let i = 0; i < 20 && !isMemoryEstablished(getProgress(db, b, now), now); i++) {
    gradeCard(db, a, 'good', now);
    gradeCard(db, b, 'good', now);
    now = new Date(Math.max(getProgress(db, b, now).due.getTime(), now.getTime() + 60_000));
  }
  expect(isMemoryEstablished(getProgress(db, b, now), now)).toBe(true);
  gradeCard(db, c, 'good', now);
  const later = new Date(now.getTime() + DAY);
  gradeCard(db, a, 'again', later);
  expect(isMemoryEstablished(getProgress(db, a, later), later)).toBe(false);

  const goal = { scopes: [{ kind: 'folder' as const, folderId: folder }], words: null };
  expect(countMemorizedOnce(db, 'ja', goal)).toBe(2);
  const input = memorizationInput(db, 'ja', { ...goal, minutesPerDay: 15 }, later);
  const flags = input.goalStarted.map((p, k) => [p.state, input.goalStartedMemorizedOnce![k]]);
  // Same words, same answer: a (relearning now) and b (review) once; c (learning) not.
  expect(input.goalStartedMemorizedOnce!.filter(Boolean)).toHaveLength(2);
  expect(flags.find(([state]) => state === 1)).toEqual([1, false]);
  expect(flags.find(([state]) => state === 3)).toEqual([3, true]);
});
