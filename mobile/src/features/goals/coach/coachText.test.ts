// Study Coach C1: every coach sentence exists in both languages and fills in its values.
import { i18n } from '@/lib/i18n';

import type { CoachKey, CoachLine } from './coachState';
import { coachText } from './coachText';

const KEYS: CoachKey[] = [
  'greet',
  'greetDue',
  'greetEmpty',
  'askPlaces',
  'askDeadline',
  'askMinutes',
  'askReminders',
  'ackPlacesNew',
  'ackPlacesMixed',
  'ackPlacesAllStarted',
  'ackPlacesEmpty',
  'ackPlacesDue',
  'ackDeadline',
  'ackDeadlineToday',
  'ackDeadlineReviewOnly',
  'ackMinutesFit',
  'ackNoLimit',
  'ackMinutesTight',
  'ackOverdue',
  'ackReminders',
  'ackNoReminders',
  'tightAccepted',
  'editPlaces',
  'editDeadline',
  'editMinutes',
  'editReminders',
  'planReady',
  'planUpdated',
  'notUnderstood',
  'notReadOffline',
  'notReadBusy',
  'notReadRemindersOff',
  'notReadFolders',
  'confirmed',
  'confirmedReviews',
  'ackOwnPace',
  'ackOwnPaceMinutes',
  'ackOwnPaceOpen',
  'ownPaceNeedsMinutes',
  'recommendOwnPace',
  'whatIfOwnPace',
  'whatIfOwnPaceOpen',
  'whatIfOwnPaceMinutes',
  'offerIntro',
  'offerKept',
  'recommendStarter',
  'recommendFixOwnPace',
];
const PARAMS = {
  count: 3,
  learned: 2,
  name: '駅',
  started: 1,
  notStarted: 2,
  date: '2026-12-20',
  days: 16,
  minutes: 10,
  busiest: 5,
  needed: 7,
  times: ['07:30', '18:00'],
  finish: '2027-01-10',
};
const formatDay = (day: string) => `<${day}>`;

test.each(['en', 'ja'])('%s: every sentence exists and has no unfilled value', (language) => {
  const t = i18n.getFixedT(language);
  for (const key of KEYS) {
    const text = coachText({ key, params: PARAMS }, t, formatDay);
    expect(text).not.toMatch(/coach\.|\{\{|\}\}/);
    expect(text.length).toBeGreaterThan(5);
  }
});

test("dates use the app's format; times are joined in the app's language", () => {
  const line: CoachLine = {
    key: 'ackDeadline',
    params: { date: '2026-12-20', days: 16, count: 2 },
  };
  expect(coachText(line, i18n.getFixedT('en'), formatDay)).toBe(
    "<2026-12-20>: 16 days, including today. That's about 2 new cards a day.",
  );
  const times: CoachLine = { key: 'ackReminders', params: { times: ['07:30', '18:00'] } };
  expect(coachText(times, i18n.getFixedT('en'), formatDay)).toBe(
    "I'll remind you at 07:30, 18:00 on days with cards to study.",
  );
  expect(coachText(times, i18n.getFixedT('ja'), formatDay)).toBe(
    '学習する単語がある日の07:30、18:00にお知らせします。',
  );
});

test('English plurals: one and many', () => {
  const t = i18n.getFixedT('en');
  expect(coachText({ key: 'greetDue', params: { count: 1 } }, t, formatDay)).toBe(
    '1 review is due today, too.',
  );
  expect(coachText({ key: 'ackPlacesNew', params: { name: '駅', count: 1 } }, t, formatDay)).toBe(
    '駅: 1 card, all new.',
  );
});

test("the AI's words are shown as they are (already checked, numbers filled in)", () => {
  const line: CoachLine = { key: 'aiReply', params: { text: 'まずは短めに始めましょう。' } };
  expect(coachText(line, i18n.getFixedT('ja'), formatDay)).toBe('まずは短めに始めましょう。');
});
