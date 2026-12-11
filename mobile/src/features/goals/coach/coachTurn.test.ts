// Study Coach v5: the context sent to the AI and how its reply is shown. Requirements: the AI
// sees the conversation but never folder names or card words; every number it mentions is
// one of the engine's facts, filled in on the phone.
import type { CoachOption } from './coachState';
import { OWN_PACE } from './coachState';
import { fillReply, turnDraft, turnOptions, type TurnFact } from './coachTurn';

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

test('plans as the AI sees them: ids and numbers only', () => {
  expect(turnOptions([option])).toEqual([
    { id: 'own-10', deadline: OWN_PACE, minutes: 10, finish: '2026-12-09', newToday: 4 },
  ]);
});

test('the reply: facts filled in from the engine; an unknown fact hides the reply', () => {
  const list: TurnFact[] = [
    { id: 'own-10.finish', kind: 'date', value: '2026-12-09' },
    { id: 'own-10.newToday', kind: 'words', value: 4 },
  ];
  expect(
    fillReply('Done by about {{own-10.finish}}, {{ own-10.newToday }} today.', list, format),
  ).toBe('Done by about <2026-12-09>, 4 words today.');
  expect(fillReply('About {{own-30.finish}}.', list, format)).toBeNull();
  expect(fillReply('Broken {{own-10.finish}', list, format)).toBeNull();
});
