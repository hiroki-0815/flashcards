// Phase 7B P8: scheduling a goal's reminders on the (fake, in-memory) phone. Requirements:
// only with permission (never asks here); replaces our earlier reminders and leaves other
// notifications alone; nothing for a paused or ended goal; a tap opens the goal's study;
// the text gives the day's numbers.
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard } from '@/features/cards/cardService';
import { gradeCard } from '@/features/study/reviewService';
import { listCardsWithProgress } from '@/features/study/studyQueueRepository';
import { createFolder, deleteFolder } from '@/features/library/folderService';
import { i18n } from '@/lib/i18n';
import { fakeNotifications } from '@/lib/testNotifications';

import { addDays, toDayKey } from './goalPlan';
import { endGoal, pauseGoal, saveGoal } from './goalService';
import { syncReminders } from './reminderService';

let db: Db;
const T0 = new Date(2026, 11, 4, 9, 0);
const today = toDayKey(T0);
const t = i18n.getFixedT('en');

beforeEach(async () => {
  ({ db } = await createTestDrizzle());
  fakeNotifications.reset();
  fakeNotifications.status = 2; // allowed
});

const ids = () => [...fakeNotifications.scheduled.keys()].sort();

function stationGoal(times: string[], cards = 30) {
  const station = createFolder(db, '駅', T0);
  for (let i = 0; i < cards; i++) createCard(db, { term: `語${i}`, folderId: station.id }, T0);
  saveGoal(
    db,
    'ja',
    {
      scopes: [{ kind: 'folder', folderId: station.id }],
      deadline: addDays(today, 13),
      reminderTimes: times,
    },
    T0,
  );
  return station;
}

test("schedules the goal's reminders, each opening its folder's study, with the day's numbers", async () => {
  const station = stationGoal(['18:00']);
  await syncReminders(db, 'ja', t, T0);
  expect(ids()).toEqual(
    Array.from({ length: 7 }, (_, i) => `study-reminder:${addDays(today, i)}T18:00`),
  );
  const first = fakeNotifications.scheduled.get(`study-reminder:${today}T18:00`)!;
  expect(first.trigger).toEqual({ type: 'date', date: new Date(2026, 11, 4, 18, 0) });
  expect(first.content.title).toBe('Time to study');
  // 30 cards over 12 days for new cards: 3 today, about 2 min (3 × 3 answers × 8 s).
  expect(first.content.body).toBe('3 new cards and 0 reviews · about 2 min');
  expect(first.content.data).toEqual({ url: `/study/session?folder=${station.id}` });
});

test('without permission nothing is scheduled, earlier reminders are removed, and it never asks', async () => {
  stationGoal(['18:00']);
  await syncReminders(db, 'ja', t, T0);
  expect(ids()).toHaveLength(7);
  fakeNotifications.status = 1; // turned off in iOS Settings
  await syncReminders(db, 'ja', t, T0);
  expect(ids()).toEqual([]);
  fakeNotifications.status = 0;
  await syncReminders(db, 'ja', t, T0);
  expect(fakeNotifications.timesAsked).toBe(0);
});

test('a new sync replaces our reminders and leaves other notifications alone', async () => {
  stationGoal(['18:00']);
  fakeNotifications.scheduled.set('other', {
    identifier: 'other',
    content: {},
    trigger: { type: 'date', date: 0 },
  });
  await syncReminders(db, 'ja', t, T0);
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'library' }], deadline: addDays(today, 1), reminderTimes: ['07:30'] },
    T0,
  );
  await syncReminders(db, 'ja', t, T0);
  expect(ids()).toEqual(['other', `study-reminder:${addDays(today, 1)}T07:30`]);
  expect(
    fakeNotifications.scheduled.get(`study-reminder:${addDays(today, 1)}T07:30`)!.content.data,
  ).toEqual({
    url: '/study/session',
  });
});

test('a paused or ended goal has no reminders', async () => {
  stationGoal(['18:00']);
  await syncReminders(db, 'ja', t, T0);
  pauseGoal(db, 'ja', T0);
  await syncReminders(db, 'ja', t, T0);
  expect(ids()).toEqual([]);
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'library' }], deadline: addDays(today, 3), reminderTimes: ['18:00'] },
    T0,
  );
  endGoal(db, 'ja', T0);
  await syncReminders(db, 'ja', t, T0);
  expect(ids()).toEqual([]);
});

test('the Inbox has its own link; Japanese texts follow the app language', async () => {
  for (let i = 0; i < 10; i++) createCard(db, { term: `語${i}` }, T0);
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: null }], deadline: today, reminderTimes: ['18:00'] },
    T0,
  );
  await syncReminders(db, 'ja', i18n.getFixedT('ja'), T0);
  const only = [...fakeNotifications.scheduled.values()];
  expect(only).toHaveLength(1);
  expect(only[0].content).toEqual({
    title: '学習の時間です',
    body: '新しいカード10枚・復習0枚・約4分',
    data: { url: '/study/session?folder=inbox' },
  });
});

test('a goal whose folder was deleted reminds of nothing, even with other reviews due', async () => {
  const station = stationGoal(['18:00']);
  const other = createCard(db, { term: '天気' }, T0);
  gradeCard(db, other.id, 'again', new Date(T0.getTime() - 86_400_000));
  deleteFolder(db, station.id, T0);
  await syncReminders(db, 'ja', t, T0);
  expect(ids()).toEqual([]);
});

test('a day with only reviews says so', async () => {
  const [card] = Array.from({ length: 1 }, () => createCard(db, { term: '天気' }, T0));
  gradeCard(db, card.id, 'good', new Date(T0.getTime() - 3 * 86_400_000));
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'library' }], deadline: today, reminderTimes: ['18:00'] },
    T0,
  );
  await syncReminders(db, 'ja', t, T0);
  expect([...fakeNotifications.scheduled.values()][0].content.body).toBe('1 review · about 1 min');
});

test("once today's study is done, today's reminders are dropped; tomorrow's stay", async () => {
  const station = stationGoal(['12:00', '18:00']);
  await syncReminders(db, 'ja', t, T0);
  expect(ids()).toContain(`study-reminder:${today}T18:00`);
  // Today's share is 3 new cards (30 over 12 days): study them, and answer every review due.
  const studyAt = new Date(2026, 11, 4, 9, 30);
  const cards = listCardsWithProgress(db, 'ja', [station.id]).slice(0, 3);
  for (const { card } of cards) gradeCard(db, card.id, 'easy', studyAt);
  const later = new Date(2026, 11, 4, 10, 0);
  await syncReminders(db, 'ja', t, later);
  expect(ids().filter((id) => id.includes(today))).toEqual([]);
  expect(ids()).toContain(`study-reminder:${addDays(today, 1)}T12:00`);
});

test('a day only partly done still gets its reminder, with what is left', async () => {
  const station = stationGoal(['18:00']);
  const [first] = listCardsWithProgress(db, 'ja', [station.id]);
  gradeCard(db, first.card.id, 'easy', new Date(2026, 11, 4, 9, 30));
  await syncReminders(db, 'ja', t, new Date(2026, 11, 4, 10, 0));
  expect(fakeNotifications.scheduled.get(`study-reminder:${today}T18:00`)!.content.body).toMatch(
    /^2 new cards/,
  );
});
