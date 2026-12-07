// Study Coach v5: the context sent to the AI and how its reply is shown. Requirements: the AI
// sees the conversation but never folder names or card words; every number it mentions is
// one of the engine's facts, filled in on the phone.
import type { CoachEntry, CoachFacts, CoachOption } from './coachState';
import { OWN_PACE } from './coachState';
import { fillReply, stepOf, turnDraft, turnFacts, turnHistory, turnOptions } from './coachTurn';

const facts: CoachFacts = {
  library: { total: 82, established: 9, dueToday: 4, retention: 90 },
  places: { name: '駅前', total: 30, notStarted: 18, dueToday: 4 },
  plan: {
    days: 5,
    dailyNew: 4,
    busiestMinutes: 9,
    overdueReviews: 0,
    overdueMinutes: 0,
    fits: true,
    minutesNeeded: null,
    todayNew: 4,
    todayMinutes: 9,
    words: 30,
    journey: null,
    reviewsFill: false,
    ownPace: { finishOn: '2026-12-09' },
  },
};
const option: CoachOption = {
  id: 'own-10',
  change: { deadline: OWN_PACE, minutes: 10 },
  minutes: 10,
  finishOn: '2026-12-09',
  newToday: 4,
};
const format = {
  day: (d: string) => `<${d}>`,
  minutes: (m: number) => `${m} min`,
  words: (n: number) => `${n} words`,
  percent: (v: number) => `${v}%`,
  times: (t: string[]) => t.join(', '),
};

test('the draft says only whether folders are chosen, never which', () => {
  const draft = turnDraft({
    placeIds: ['folder-id-1'],
    deadline: OWN_PACE,
    minutes: 10,
    finalCheck: false,
  });
  expect(draft).toEqual({ foldersChosen: true, deadline: OWN_PACE, minutes: 10 });
});

test("facts: the engine's numbers with ids; the place name is not one of them", () => {
  const list = turnFacts(
    { placeIds: ['x'], deadline: OWN_PACE, minutes: 10, finalCheck: false },
    facts,
    [option],
  );
  const byId = Object.fromEntries(list.map((f) => [f.id, f.value]));
  expect(byId).toMatchObject({
    'selection.words': 30,
    'plan.finish': '2026-12-09',
    'draft.minutes': 10,
    'own-10.finish': '2026-12-09',
    'own-10.newToday': 4,
    retention: 90,
  });
  expect(JSON.stringify(list)).not.toContain('駅前');
});

test('plans as the AI sees them: ids and numbers only', () => {
  expect(turnOptions([option])).toEqual([
    { id: 'own-10', deadline: OWN_PACE, minutes: 10, finish: '2026-12-09', newToday: 4 },
  ]);
});

test('history: the last 8 entries; a message refused for naming a folder is left out', () => {
  const entries: CoachEntry[] = [
    { id: 0, from: 'coach', lines: [{ key: 'askDeadline' }], ask: null },
    { id: 1, from: 'learner', change: {}, text: '駅前も入れて' },
    { id: 2, from: 'coach', lines: [{ key: 'notReadFolders' }], ask: null },
    { id: 3, from: 'learner', change: {}, text: 'わかんない' },
  ];
  const render = (e: CoachEntry) =>
    e.from === 'learner' ? e.text : e.lines.map((l) => l.key).join(' ');
  expect(turnHistory(entries, render)).toEqual([
    { from: 'coach', text: 'askDeadline' },
    { from: 'coach', text: 'notReadFolders' },
    { from: 'learner', text: 'わかんない' },
  ]);
  const many = Array.from({ length: 12 }, (_, i): CoachEntry => ({
    id: i,
    from: 'learner',
    change: {},
    text: `t${i}`,
  }));
  expect(turnHistory(many, render).map((h) => h.text)).toEqual([
    't4',
    't5',
    't6',
    't7',
    't8',
    't9',
    't10',
    't11',
  ]);
});

test('the reply: facts filled in from the engine; an unknown fact hides the reply', () => {
  const list = turnFacts(
    { placeIds: ['x'], deadline: OWN_PACE, minutes: 10, finalCheck: false },
    facts,
    [option],
  );
  expect(
    fillReply('Done by about {{own-10.finish}}, {{ own-10.newToday }} today.', list, format),
  ).toBe('Done by about <2026-12-09>, 4 words today.');
  expect(fillReply('About {{own-30.finish}}.', list, format)).toBeNull();
  expect(fillReply('Broken {{own-10.finish}', list, format)).toBeNull();
});

test('the step the AI is told: not the folders (tap-only)', () => {
  expect(stepOf({ kind: 'question', slot: 'places' })).toBeNull();
  expect(stepOf({ kind: 'question', slot: 'minutes' })).toBe('minutes');
  expect(
    stepOf({ kind: 'offer', options: [], recommended: null, complete: false, resume: null }),
  ).toBe('offer');
  expect(stepOf({ kind: 'start' })).toBeNull();
});
