// Study Coach, words first (P4), on the real screens: router, database and planning engine are
// real (only the phone's notifications are an in-memory fake, and the AI is never reached:
// every message here is read on the phone). Requirements (approved 2026-12-09):
// - Today's "Set a study goal" opens this coach; the flow is words → the recommended daily time
//   and the likely date → accept or adjust → reminders → the plan card → confirm;
// - every estimate shown is the unified planning result for that exact request;
// - less time keeps the words and recalculates the date; a deadline only when asked for;
// - what is saved is what was shown: a flexible goal at the plan's time (new words as they
//   fit), or a deadline goal with the spread its check simulated; nothing before "Start".
// - (P4b, 2026-12-10) new goals aim at every word: the plan states the time, 90% and 95% as
//   milestones and when all words are likely memorized (by month); saved as an all-word goal.
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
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

import { formatPeriod, type PeriodRange } from '../components/useFormatPeriod';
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
/** The AI as the app sees it: `answer` for each call (v6), or no connection. */
const mockServer: {
  calls: number;
  bodies: Record<string, unknown>[];
  answer: ((body: Record<string, unknown>) => unknown) | 'offline' | null;
} = { calls: 0, bodies: [], answer: null };
jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' } } }, error: null }),
      signInAnonymously: async () => ({ data: { session: null }, error: new Error('unused') }),
    },
    functions: {
      invoke: async (_name: string, request?: { body?: Record<string, unknown> }) => {
        mockServer.calls++;
        mockServer.bodies.push(request?.body ?? {});
        if (mockServer.answer === 'offline') throw new Error('network');
        return { data: mockServer.answer?.(request?.body ?? {}) ?? null, error: null };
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
  mockServer.bodies = [];
  mockServer.answer = null;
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
/** A period by month, as the app shows it (this year from the test clock). */
const period = (range: PeriodRange) =>
  formatPeriod(range, 'en', Number(toDayKey(T0).slice(0, 4)), (m) => `from ${m}`);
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
    1,
    { now: T0 },
  );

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
  // The numbers are the plan's own: every word is the goal, its milestones on the way.
  said(`This plan covers all 12 words. I recommend ${plan.minutes} min a day.`);
  // The dates: a card in the message (not sentences), for the recommended daily time.
  const { held90, held95 } = plan.allWords!.chosen.milestones;
  const dates = screen.getAllByTestId('coach-dates').at(-1)!;
  expect(dates).toHaveTextContent(new RegExp(`^At ${plan.minutes} min a day`));
  if (held90) {
    expect(within(dates).getByTestId('coach-dates-90')).toHaveTextContent(
      `90% memorizedaround ${fmt(held90.likely)}`,
    );
  }
  // 95% by month, never one day (P7: its runs can split into an early and a late group).
  if (held95) {
    expect(within(dates).getByTestId('coach-dates-95')).toHaveTextContent(
      `95% memorizedaround ${period(held95)}`,
    );
  }
  expect(plan.reached).not.toBeNull();
  expect(within(dates).getByTestId('coach-dates-all')).toHaveTextContent(/^Every word memorized/);
  expect(screen.queryByText(/memorized around .* and 95% around/)).toBeNull(); // not said twice
  expect(screen.queryByText(/100% of them/)).toBeNull();
  // No deadline question unless asked for.
  expect(screen.queryByText('By when do you need them?')).toBeNull();
  expect(screen.getByRole('button', { name: 'I have a deadline' })).toBeOnTheScreen();

  await tap(accept);
  said(`Great, let's go with ${plan.minutes} min a day!`);
  await tap('No reminders');
  said("Here's your plan. Start whenever you're ready.");
  expect(screen.getByTestId('plan-card-minutes')).toHaveTextContent(`${plan.minutes} min a day`);
  expect(screen.getByTestId('plan-card-all')).toHaveTextContent(/^Every word memorized/);
  if (held90) {
    expect(screen.getByTestId('plan-card-90')).toHaveTextContent(
      `90% memorizedaround ${fmt(held90.likely)}`,
    );
  }
  if (held95) {
    expect(screen.getByTestId('plan-card-95')).toHaveTextContent(
      `95% memorizedaround ${period(held95)}`,
    );
  }
  expect(getGoal(db, 'ja')).toBeNull(); // nothing saved before "Start this plan"

  await tap('Start this plan');
  expect(getGoal(db, 'ja')).toMatchObject({
    status: 'active',
    adaptive: true,
    minutesPerDay: plan.minutes,
    coverageTarget: 1,
    allWords: true,
    words: null,
    newWords: null,
    scopes: [{ kind: 'folder', folderId: station }],
  });
  said('Your plan is set!');
  expect(mockServer.calls).toBe(0);
});

test('other daily times: each with its own all-word outlook; the chosen one is saved', async () => {
  await openCoach();
  await pickStation();
  const { plan } = await planFor(null);
  await waitFor(() => screen.getByRole('button', { name: `Use ${plan.minutes} min a day` }), WAIT);
  await tap(`Use ${plan.minutes} min a day`);
  await tap('No reminders');
  // From the plan card: every other daily time, each from its own plan.
  await tap('Change daily time');
  const ten = (await planFor(10)).plan;
  await waitFor(() => expect(screen.getByTestId('plan-time-10')).toBeOnTheScreen(), WAIT);
  const ten90 = ten.allWords!.chosen.milestones.held90;
  expect(screen.getByTestId('plan-time-10')).toHaveTextContent(
    ten.reached
      ? new RegExp(
          `^10 min a day${ten90 ? `90% around ${fmt(ten90.likely)} · ` : ''}all words `,
          'i',
        )
      : /^10 min a dayAll words: not within a year$/,
  );
  expect(screen.queryByTestId(`plan-time-${plan.minutes}`)).toBeNull();

  await fireEvent.press(screen.getByTestId('plan-time-10'));
  await act(async () => {});
  said('Sure, 10 min a day.');
  await waitFor(() => screen.getByRole('button', { name: 'Start this plan' }), WAIT);
  await tap('Start this plan');
  expect(getGoal(db, 'ja')).toMatchObject({
    minutesPerDay: 10,
    adaptive: true,
    words: null,
    allWords: true,
  });
});

// M4.2 (approved 2026-12-11): every typed message goes to the AI when online (no phrases are
// read on the phone); its moves are applied by the conversation. Before M4.2 this test required
// "I don't have that much time" to be read on the phone without a call (a keyword list).
const v6 =
  (moves: unknown[], reply: string | null = null) =>
  () => ({ version: 6, moves, reply });
const typeAndSend = async (text: string) => {
  await fireEvent.changeText(screen.getByTestId('coach-input'), text);
  await fireEvent(screen.getByTestId('coach-input'), 'submitEditing');
  await act(async () => {});
};

test('typed "I don\'t have that much time" goes to the AI; its reading (dissatisfied with the time) offers shorter times', async () => {
  await openCoach();
  await pickStation();
  const { plan } = await planFor(null);
  await waitFor(() => screen.getByRole('button', { name: `Use ${plan.minutes} min a day` }), WAIT);
  mockServer.answer = v6([{ type: 'dissatisfied', about: 'time' }]);
  await typeAndSend("I don't have that much time");
  expect(mockServer.calls).toBe(1);
  // What was sent: the ledger and the message, never a folder name.
  const body = mockServer.bodies[0];
  expect(body).toMatchObject({ version: 6, open: 'plan', text: "I don't have that much time" });
  expect(JSON.stringify(body)).not.toContain('駅');
  if (plan.minutes === 5) {
    await waitFor(() => said('5 min a day is the shortest plan I make.'), WAIT);
  } else {
    await waitFor(() => expect(screen.getByTestId('plan-time-5')).toBeOnTheScreen(), WAIT);
  }
});

test('even a simple "10 min" goes to the AI when online; the plan changes only by its moves', async () => {
  await openCoach();
  await pickStation();
  const { plan } = await planFor(null);
  await waitFor(() => screen.getByRole('button', { name: `Use ${plan.minutes} min a day` }), WAIT);
  // The AI read it as a question about 10 min, not a change: nothing applied, a preview.
  mockServer.answer = v6([{ type: 'hypothetical', values: { minutes: 10 } }]);
  await typeAndSend('10 min?');
  expect(mockServer.calls).toBe(1);
  await waitFor(
    () => expect(screen.getByRole('button', { name: 'Change it' })).toBeOnTheScreen(),
    WAIT,
  );
});

// M4.4 (2026-12-12): the coach's words for a typed turn (explain-plan): a second call only when
// there is something to explain; its words open the answer, the plan's lines stay the app's;
// any failure keeps the templates.
describe("the coach's words (explain-plan)", () => {
  /** interpret-goal (v6) reads a wish for short sessions, with a reaction; explain-plan answers `words`. */
  const server = (words: unknown) => (body: Record<string, unknown>) =>
    body.version === 6
      ? {
          version: 6,
          moves: [{ type: 'preference', preference: 'prefersShortSessions', by: 'learner' }],
          reply: "You'd like to keep sessions short.",
        }
      : words;

  test("a wish the AI reacted to, next to the plan: its reaction opens the answer, the app's lines follow", async () => {
    await openCoach();
    await pickStation();
    const { plan } = await planFor(null);
    await waitFor(
      () => screen.getByRole('button', { name: `Use ${plan.minutes} min a day` }),
      WAIT,
    );
    mockServer.answer = server({
      version: 1,
      text: 'Short sessions make sense when you study in small gaps of your day.',
      usage: null,
    });
    await typeAndSend("I'd like short sessions if possible");
    await waitFor(
      () => said('Short sessions make sense when you study in small gaps of your day.'),
      WAIT,
    );
    // Two calls for one turn: reading it, then the words, which replace the first reaction.
    expect(mockServer.calls).toBe(2);
    expect(mockServer.bodies[1]).toMatchObject({ version: 1, next: 'proposal' });
    expect(JSON.stringify(mockServer.bodies[1])).not.toContain('駅');
    expect(screen.queryByText(/You'd like to keep sessions short\./)).toBeNull();
    // The plan's own options stay.
    expect(screen.getByRole('button', { name: `Use ${plan.minutes} min a day` })).toBeOnTheScreen();
  });

  test("no usable words (the server refused them): the app's own lines", async () => {
    await openCoach();
    await pickStation();
    const { plan } = await planFor(null);
    await waitFor(
      () => screen.getByRole('button', { name: `Use ${plan.minutes} min a day` }),
      WAIT,
    );
    mockServer.answer = server({ version: 1, text: null, usage: null });
    await typeAndSend('short sessions please');
    await waitFor(() => said("You'd like to keep sessions short."), WAIT);
    expect(mockServer.calls).toBe(2);
    expect(screen.getByRole('button', { name: `Use ${plan.minutes} min a day` })).toBeOnTheScreen();
  });

  test("a plain exact time: one call only (the acknowledgement is the app's)", async () => {
    await openCoach();
    await pickStation();
    const { plan } = await planFor(null);
    await waitFor(
      () => screen.getByRole('button', { name: `Use ${plan.minutes} min a day` }),
      WAIT,
    );
    const other = plan.minutes === 10 ? 15 : 10;
    mockServer.answer = v6([{ type: 'set', slot: 'minutes', value: other, certainty: 'firm' }]);
    await typeAndSend(`${other} min a day`);
    await waitFor(() => said(`Sure, ${other} min a day.`), WAIT);
    await waitFor(() => screen.getByRole('button', { name: `Use ${other} min a day` }), WAIT);
    expect(mockServer.calls).toBe(1);
  });
});

test('offline: a simply formatted value is still read; words need a connection', async () => {
  await openCoach();
  await pickStation();
  const { plan } = await planFor(null);
  await waitFor(() => screen.getByRole('button', { name: `Use ${plan.minutes} min a day` }), WAIT);
  mockServer.answer = 'offline';
  const other = plan.minutes === 10 ? 15 : 10;
  await typeAndSend(`${other}分`);
  await waitFor(() => said(`Sure, ${other} min a day.`), WAIT);
  await typeAndSend('ちょっと短めで');
  await waitFor(
    () => expect(screen.getByTestId('coach-input')).toHaveDisplayValue('ちょっと短めで'),
    WAIT,
  );
});

test('an unusable AI answer changes nothing', async () => {
  await openCoach();
  await pickStation();
  const { plan } = await planFor(null);
  await waitFor(() => screen.getByRole('button', { name: `Use ${plan.minutes} min a day` }), WAIT);
  mockServer.answer = () => ({ version: 6, moves: [{ type: 'set', slot: 'minutes', value: 999 }] });
  await typeAndSend('999分');
  await waitFor(() => said("Sorry, I didn't quite get that."), WAIT);
  await fireEvent.press(screen.getByRole('button', { name: `Use ${plan.minutes} min a day` }));
  await act(async () => {});
  said(`Great, let's go with ${plan.minutes} min a day!`);
});

describe('the visible draft (M4.5)', () => {
  test("in view while the plan is discussed: the engine's own time, editable; gone at the card", async () => {
    await openCoach();
    expect(screen.queryByTestId('draft-summary')).toBeNull(); // no words chosen yet
    await pickStation();
    const { plan } = await planFor(null);
    await waitFor(
      () => screen.getByRole('button', { name: `Use ${plan.minutes} min a day` }),
      WAIT,
    );
    const summary = screen.getByTestId('draft-summary');
    // The plan's own time, marked as the recommendation (no word about who decided).
    const label = (id: string, text: string) =>
      expect(within(screen.getByTestId(id)).getByText(text)).toBeOnTheScreen();
    label('draft-words', 'All 12 words · 駅');
    label('draft-time', `${plan.minutes} min a day (recommended)`);
    label('draft-deadline', 'No deadline');
    expect(within(summary).queryByTestId('draft-recommended')).toBeNull();
    // Tapping the daily time offers the other times, as the conversation's button does.
    await fireEvent.press(within(summary).getByTestId('draft-time'));
    await waitFor(() => expect(screen.getByTestId('plan-time-10')).toBeOnTheScreen(), WAIT);
    await fireEvent.press(screen.getByTestId('plan-time-10'));
    await act(async () => {});
    const ten = (await planFor(10)).plan;
    await waitFor(() => screen.getByRole('button', { name: 'Use 10 min a day' }), WAIT);
    // The learner's time, with the recommendation next to it.
    label('draft-time', '10 min a day');
    label('draft-recommended', `Recommended: ${ten.recommendedMinutes} min a day`);
    // The deadline item asks for one.
    await fireEvent.press(screen.getByTestId('draft-deadline'));
    await act(async () => {});
    said('By when do you need them?');
    // Accepted: the card shows it all, the summary goes.
    await fireEvent.press(screen.getByTestId('deadline-preset-30'));
    await act(async () => {});
    await waitFor(() => screen.getByRole('button', { name: 'Use this plan' }), WAIT);
    label('draft-deadline', `By ${fmt(addDays(today, 29))}`);
    await tap('Use this plan');
    expect(screen.queryByTestId('draft-summary')).toBeNull();
  });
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
    said(`You should have every word memorized by ${fmt(day)} at ${plan.minutes} min a day.`);
  }
  await tap('Use this plan');
  await tap('No reminders');
  await tap('Start this plan');
  expect(getGoal(db, 'ja')).toMatchObject({
    adaptive: false,
    deadline: day,
    minutesPerDay: checked.minutes,
    newWords: check.newWords,
    allWords: true,
  });
});
