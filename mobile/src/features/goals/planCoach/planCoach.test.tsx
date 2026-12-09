// Study Coach, words first (P4), on the real screens: router, database and planning engine are
// real (only the phone's notifications are an in-memory fake, and the AI is never reached:
// every message here is read on the phone). Requirements (approved 2026-12-09):
// - Today's "Set a study goal" opens this coach; the flow is words → the recommended daily time
//   and the likely date → accept or adjust → reminders → the plan card → confirm;
// - every estimate shown is the unified planning result for that exact request;
// - less time keeps the words and recalculates the date; a deadline only when asked for;
// - what is saved is what was shown: a flexible goal at the plan's time (new words as they
//   fit), or a deadline goal with the spread its check simulated; nothing before "Start".
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Text } from 'react-native';

import TodayTab from '@/app/(tabs)/index';
import CoachRoute from '@/app/coach';
import GoalRoute from '@/app/goal';
import { newId } from '@/db/ids';
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { insertCard } from '@/features/cards/cardRepository';
import { createCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { setLearningLanguage } from '@/features/settings/settingsService';
import { insertNewReviewState } from '@/features/study/reviewStateRepository';
import { normalizeTerm } from '@/lib/text';
import { fakeNotifications } from '@/lib/testNotifications';

import { addDays, fromDayKey, toDayKey, type DayKey } from '../goalPlan';
import { getGoal } from '../goalService';
import { memorizationPlanResult } from '../memorizationService';

const mockDb: { current?: Db } = {};
jest.mock('@/db/client', () => ({
  get db() {
    return mockDb.current;
  },
}));
jest.mock('expo-sqlite', () => jest.requireActual('@/db/testChangeListeners').expoSqliteMock);
const mockClock = { ms: new Date(2026, 11, 9, 9, 0).getTime() }; // Wed 9 Dec 2026, 09:00
jest.mock('@/lib/clock', () => ({ now: () => new Date(mockClock.ms) }));
// The coach's typing pauses: off, so each message is there at once.
jest.mock('../coach/coachPacing', () => {
  const actual = jest.requireActual<typeof import('../coach/coachPacing')>('../coach/coachPacing');
  return {
    ...actual,
    revealSteps: (entries: Parameters<typeof actual.revealSteps>[0]) =>
      actual.revealSteps(entries).map((step) => ({ ...step, delayMs: 0 })),
  };
});
const mockServer = { calls: 0 };
jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' } } }, error: null }),
      signInAnonymously: async () => ({ data: { session: null }, error: new Error('unused') }),
    },
    functions: {
      invoke: async () => {
        mockServer.calls++;
        return { data: null, error: null };
      },
    },
  },
}));

let db: Db;
let station: string;
const T0 = new Date(mockClock.ms);
const today = toDayKey(T0);
const WAIT = { timeout: 12_000 };

function addCards(n: number, folderId: string | null, prefix: string) {
  const first = createCard(db, { term: `${prefix}0`, folderId }, T0);
  db.transaction((tx) => {
    for (let i = 1; i < n; i++) {
      const id = newId();
      const term = `${prefix}${i}`;
      insertCard(tx, {
        ...first,
        id,
        position: first.position - i,
        term,
        termNormalized: normalizeTerm(term),
      });
      insertNewReviewState(tx, id, T0);
    }
  });
}

beforeEach(async () => {
  db = (await createTestDrizzle()).db;
  mockDb.current = db;
  setLearningLanguage(db, 'ja');
  fakeNotifications.reset();
  mockServer.calls = 0;
  station = createFolder(db, '駅', T0).id;
  addCards(12, station, '駅');
  addCards(20, createFolder(db, '食べ物', T0).id, '食');
});

async function openCoach() {
  await renderRouter(
    {
      _layout: () => <Stack />,
      index: TodayTab,
      coach: CoachRoute,
      goal: GoalRoute,
      'study/session': () => <Text>session</Text>,
      'card/new': () => <Text>new card</Text>,
    },
    { initialUrl: '/' },
  );
  await act(async () => {});
  await fireEvent.press(screen.getByTestId('set-goal'));
  await act(async () => {});
}
const tap = async (name: string | RegExp, role: 'button' | 'checkbox' = 'button') => {
  await fireEvent.press(screen.getByRole(role, { name }));
  await act(async () => {});
};
const fmt = (day: DayKey) =>
  fromDayKey(day)!.toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' });
/** The coach said this sentence (a message's sentences share one bubble). */
const said = (text: string | RegExp) =>
  expect(
    screen.getAllByText(
      typeof text === 'string' ? new RegExp(text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')) : text,
    ).length,
  ).toBeGreaterThan(0);

/** The plan the engine works out for 駅 (as the coach asks for it). */
const planFor = (minutes: number | null, deadline: DayKey | null = null, folderId = station) =>
  memorizationPlanResult(
    db,
    'ja',
    {
      scopes: [{ kind: 'folder', folderId }],
      words: null,
      minutesPerDay: minutes,
      deadline,
    },
    0.9,
    { now: T0 },
  );

/** A folder big enough that the recommendation is more than the shortest time. */
function addTravel() {
  const travel = createFolder(db, '旅行', T0).id;
  addCards(150, travel, '旅');
  return travel;
}

async function pickStation() {
  await tap(/^駅 · 12$/, 'checkbox');
  await tap('Use this folder');
}

test('the default flow: words, the recommended plan, accept, reminders, the card, saved as shown', async () => {
  await openCoach();
  expect(screen).toHavePathname('/coach');
  said(
    "Hi! Which words would you like to memorize? Pick one or more folders, and we'll find a pace that suits you.",
  );
  await pickStation();
  said('駅: 12 words, all new to you.');

  const { plan } = await planFor(null);
  const accept = `Use ${plan.minutes} min a day`;
  await waitFor(() => expect(screen.getByRole('button', { name: accept })).toBeOnTheScreen(), WAIT);
  // The numbers are the plan's own.
  // Every word is in the plan; 90% of them memorized, on the plan's own date.
  said(
    `All 12 words are in your plan. About ${plan.minutes} min a day is enough to memorize 90% of them (11 words).`,
  );
  said(`That's likely around ${fmt(plan.reached!.likely)}`);
  // No deadline question unless asked for.
  expect(screen.queryByText('By when do you need them?')).toBeNull();
  expect(screen.getByRole('button', { name: 'I have a deadline' })).toBeOnTheScreen();

  await tap(accept);
  said(`Great, let's go with ${plan.minutes} min a day!`);
  await tap('No reminders');
  said("Here's your plan. Start whenever you're ready.");
  expect(screen.getByTestId('plan-card-minutes')).toHaveTextContent(`${plan.minutes} min a day`);
  expect(screen.getByTestId('plan-card-likely')).toHaveTextContent(
    `Likely around ${fmt(plan.reached!.likely)}`,
  );
  expect(getGoal(db, 'ja')).toBeNull(); // nothing saved before "Start this plan"

  await tap('Start this plan');
  expect(getGoal(db, 'ja')).toMatchObject({
    status: 'active',
    adaptive: true,
    minutesPerDay: plan.minutes,
    coverageTarget: 0.9,
    words: null,
    newWords: null,
    scopes: [{ kind: 'folder', folderId: station }],
  });
  said('Your plan is set!');
  expect(mockServer.calls).toBe(0);
});

test('less time: the same words, each time with its own date; the chosen one is saved', async () => {
  const travel = addTravel();
  await openCoach();
  await tap(/^旅行 · 150$/, 'checkbox');
  await tap('Use this folder');
  const { plan } = await planFor(null, null, travel);
  expect(plan.minutes).toBeGreaterThan(5);
  await waitFor(() => screen.getByRole('button', { name: /^Use / }), WAIT);

  await tap('I have less time');
  const five = (await planFor(5, null, travel)).plan;
  await waitFor(() => expect(screen.getByTestId('plan-time-5')).toBeOnTheScreen(), WAIT);
  expect(screen.getByTestId('plan-time-5')).toHaveTextContent(
    `5 min a day${five.reached ? `Likely around ${fmt(five.reached.likely)}` : 'Not within a year'}`,
  );
  expect(screen.queryByTestId(`plan-time-${plan.minutes}`)).toBeNull();

  await fireEvent.press(screen.getByTestId('plan-time-5'));
  await act(async () => {});
  said('Sure, 5 min a day. All 150 words stay in the plan.');
  await waitFor(() => screen.getByRole('button', { name: 'Use 5 min a day' }), WAIT);
  await tap('Use 5 min a day');
  await tap('No reminders');
  await tap('Start this plan');
  expect(getGoal(db, 'ja')).toMatchObject({ minutesPerDay: 5, adaptive: true, words: null });
});

test('typed "I have less time" is read on the phone and does the same', async () => {
  addTravel();
  await openCoach();
  await tap(/^旅行 · 150$/, 'checkbox');
  await tap('Use this folder');
  await waitFor(() => screen.getByRole('button', { name: 'I have less time' }), WAIT);
  await fireEvent.changeText(screen.getByTestId('coach-input'), "I don't have that much time");
  await fireEvent(screen.getByTestId('coach-input'), 'submitEditing');
  await act(async () => {});
  await waitFor(() => expect(screen.getByTestId('plan-time-5')).toBeOnTheScreen(), WAIT);
  expect(mockServer.calls).toBe(0);
});

test('a deadline when asked for: checked by the engine and saved with the spread it simulated', async () => {
  await openCoach();
  await pickStation();
  const { plan } = await planFor(null);
  await waitFor(() => screen.getByRole('button', { name: 'I have a deadline' }), WAIT);
  await tap('I have a deadline');
  said('By when do you need them?');
  await fireEvent.press(screen.getByTestId('deadline-preset-30'));
  await act(async () => {});
  const day = addDays(today, 29);
  said(`A deadline of ${fmt(day)}, with the same words.`);
  const checked = (await planFor(null, day)).plan;
  const check = checked.deadline!;
  if (!check.estimable) throw new Error('expected an estimable check');
  await waitFor(() => screen.getByRole('button', { name: 'Use this plan' }), WAIT);
  if (check.likelihood === 'likely') {
    said(
      `${fmt(day)} works: with ${plan.minutes} min a day, 11 of your 12 words are likely memorized by then.`,
    );
  }
  await tap('Use this plan');
  await tap('No reminders');
  await tap('Start this plan');
  expect(getGoal(db, 'ja')).toMatchObject({
    adaptive: false,
    deadline: day,
    minutesPerDay: checked.minutes,
    newWords: check.newWords,
  });
});
