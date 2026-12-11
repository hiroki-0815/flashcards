// The coach and the goal screen agree (P4 iPhone check, 2026-12-09): right after a plan is
// saved in the coach, with no new answers and no changed input, the goal's screen shows the same
// forecast the coach recommended. Real router, database and planning engine.
// P4b/P5 (2026-12-10): new goals aim at every word, and the goal's screens read the same
// all-word plan as the coach (milestones by day, every word by month; provisional labelled).
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter, screen, testRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import TodayTab from '@/app/(tabs)/index';
import CoachRoute from '@/app/coach';
import GoalRoute from '@/app/goal';
import GoalDetailsRoute from '@/app/goal-details';
import { newId } from '@/db/ids';
import { databaseChanged } from '@/db/testChangeListeners';
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { insertCard } from '@/features/cards/cardRepository';
import { createCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { setLearningLanguage } from '@/features/settings/settingsService';
import { insertNewReviewState } from '@/features/study/reviewStateRepository';
import { gradeCard } from '@/features/study/reviewService';
import { listCardsWithProgress } from '@/features/study/studyQueueRepository';
import { normalizeTerm } from '@/lib/text';
import { fakeNotifications } from '@/lib/testNotifications';

import { formatPeriod, type PeriodRange } from '../components/useFormatPeriod';
import { getGoal } from '../goalService';
import { addDays, fromDayKey, toDayKey, type DayKey } from '../goalPlan';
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
const WAIT = { timeout: 12_000 };

function addCards(n: number, folderId: string | null, prefix: string, at: Date) {
  const first = createCard(db, { term: `${prefix}0`, folderId }, at);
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
      insertNewReviewState(tx, id, at);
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
});

const period = (range: PeriodRange) => formatPeriod(range, 'en', 2026, (m) => `from ${m}`);
const fmt = (day: DayKey) =>
  fromDayKey(day)!.toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' });
const tap = async (name: string | RegExp, role: 'button' | 'checkbox' = 'button') => {
  await fireEvent.press(screen.getByRole(role, { name }));
  await act(async () => {});
};

/** Today → coach → the 駅 folder → accept the recommendation → no reminders → start → back. */
async function planAndSaveInCoach(deadlinePreset: number | null = null) {
  await renderRouter(
    {
      _layout: () => <Stack />,
      index: TodayTab,
      coach: CoachRoute,
      goal: GoalRoute,
      'goal-details': GoalDetailsRoute,
      'study/session': () => <Text>session</Text>,
      'card/new': () => <Text>new card</Text>,
    },
    { initialUrl: '/' },
  );
  await act(async () => {});
  await fireEvent.press(screen.getByTestId('set-goal'));
  await act(async () => {});
  await tap(/^駅 · \d+$/, 'checkbox');
  await tap('Use this folder');
  await waitFor(() => screen.getByRole('button', { name: /^Use \d+ min a day$/ }), WAIT);
  if (deadlinePreset === null) {
    await tap(/^Use \d+ min a day$/);
  } else {
    await tap('I have a deadline');
    await fireEvent.press(screen.getByTestId(`deadline-preset-${deadlinePreset}`));
    await act(async () => {});
    await waitFor(() => screen.getByRole('button', { name: 'Use this plan' }), WAIT);
    await tap('Use this plan');
  }
  await tap('No reminders');
  const card = screen.getByTestId('plan-card');
  const cardText = [card, ...within(card).queryAllByText(/./)]
    .map((n) => (typeof n.props.children === 'string' ? n.props.children : ''))
    .join('\n');
  await tap('Start this plan');
  await tap('Later');
  // The phone's SQLite announces the write (the test stand-in needs telling).
  await databaseChanged('study_plans', 'study_plan_targets', 'study_plan_cards');
  expect(screen).toHavePathname('/');
  await waitFor(() => expect(screen.getByTestId('goal-place')).toBeOnTheScreen(), WAIT);
  return cardText;
}

/** What the goal's own screen says, once its forecast is worked out. */
async function goalScreenOutlook() {
  await fireEvent.press(screen.getByTestId('goal-place'));
  await act(async () => {});
  const details = within(screen.getByTestId('details-outlook'));
  await waitFor(
    () =>
      expect(
        details.queryByTestId('outlook-all') ?? details.getByTestId('outlook-period'),
      ).toBeOnTheScreen(),
    WAIT,
  );
  return details;
}

const request = () => ({
  scopes: [{ kind: 'folder' as const, folderId: station }],
  words: null,
  minutesPerDay: null,
  deadline: null,
});

test('an ordinary record: the goal screen and Today show what the coach planned, right after saving', async () => {
  addCards(100, station, '駅', T0);
  const { plan } = await memorizationPlanResult(db, 'ja', request(), 1, { now: T0 });
  expect(plan.recommendation).toBe('efficient');
  const { held90, held95, all } = plan.allWords!.chosen.milestones;
  expect(held90 && held95 && all).toBeTruthy();
  const cardText = await planAndSaveInCoach();
  expect(cardText).toContain(`around ${fmt(held90!.likely)}`);
  expect(cardText).toContain(`around ${period(held95!)}`);
  expect(cardText).toContain(period(all!));
  // Today's goal line: the next milestone and every word, as the coach said.
  expect(await screen.findByTestId('goal-outlook', {}, WAIT)).toHaveTextContent(
    `90% around ${fmt(held90!.likely)} · every word ${period(all!)}`,
  );
  const details = await goalScreenOutlook();
  expect(details.getByTestId('outlook-all')).toHaveTextContent(
    `Every word: likely ${period(all!)}`,
  );
  expect(details.getByTestId('outlook-milestone-90')).toHaveTextContent(
    `90% memorizedaround ${fmt(held90!.likely)}`,
  );
  expect(details.getByTestId('outlook-milestone-95')).toHaveTextContent(
    `95% memorizedaround ${period(held95!)}`, // by month (P7)
  );
});

test('a deadline goal: the goal screen shows the dates the coach planned for that deadline', async () => {
  addCards(12, station, '駅', T0);
  const deadline = addDays(toDayKey(T0), 29); // the one-month preset
  const { plan } = await memorizationPlanResult(db, 'ja', { ...request(), deadline }, 1, {
    now: T0,
  });
  expect(plan.deadline).not.toBeNull();
  const { held90, all } = plan.allWords!.chosen.milestones;
  expect(held90 && all).toBeTruthy();
  const cardText = await planAndSaveInCoach(30);
  expect(getGoal(db, 'ja')).toMatchObject({
    deadline,
    minutesPerDay: plan.minutes,
    allWords: true,
  });
  expect(cardText).toContain(`around ${fmt(held90!.likely)}`);
  const details = await goalScreenOutlook();
  expect(details.getByTestId('outlook-milestone-90')).toHaveTextContent(
    `90% memorizedaround ${fmt(held90!.likely)}`,
  );
  expect(details.getByTestId('outlook-all')).toHaveTextContent(
    `Every word: likely ${period(all!)}`,
  );
});

/**
 * Found on the iPhone (2026-12-09): a short record in which many reviewed words were forgotten.
 * The coach gave a typical learner's plan, labelled provisional; the goal screen, simulating the
 * learner's raw record, gave a much later date or "not within a year" with nothing changed.
 * A mandatory P5 acceptance criterion (was \`test.failing\` until the shared plan fixed it).
 *
 * 30 s instead of 15: about 4 s alone, but planning such a record simulates the whole year at
 * 64 runs (some runs keep forgetting a word, so the planner can't stop early: the deck model's
 * known slow-tail limit, left as is for now, 2026-12-11). Under \`pnpm check\`, next to the
 * journey tests' 30–45 s synchronous forecasts (older than P4b), it passed 15 s.
 */
const FORGETFUL_TIMEOUT = 30_000;
test(
  "a short, forgetful record: the goal screen shows the coach's provisional dates, labelled provisional",
  async () => {
    // 40 words, all studied and often forgotten (small: planning such a record simulates
    // the whole year, since some runs keep forgetting a word; the same case).
    addCards(40, station, '駅', new Date(2026, 10, 1));
    const words = listCardsWithProgress(db, 'ja', undefined)
      .map((r) => r.card.id)
      .slice(0, 40);
    words.forEach((id, k) => gradeCard(db, id, 'easy', new Date(2026, 10, 20, 9, k)));
    for (const day of [6, 7]) {
      words.forEach((id, k) => {
        gradeCard(db, id, 'again', new Date(2026, 11, day, 9, k));
        gradeCard(db, id, 'easy', new Date(2026, 11, day, 10, k));
      });
    }
    const { plan, confidence } = await memorizationPlanResult(db, 'ja', request(), 1, { now: T0 });
    // The case itself (if these fail, the data no longer builds it: fix the data, not the check).
    expect(confidence).toBe('provisional');
    expect(plan.allWords!.basis).toBe('typical');
    const held90 = plan.allWords!.chosen.milestones.held90!;
    const date = fmt(held90.likely);

    const cardText = await planAndSaveInCoach();
    expect(cardText).toContain(date);
    const details = await goalScreenOutlook();
    expect(details.queryByTestId('outlook-period')).toBeNull(); // no "not within a year"
    expect(details.getByTestId('outlook-milestone-90')).toHaveTextContent(
      `90% memorizedaround ${date}`,
    );
    expect(details.getByTestId('outlook-note-typicalLearner')).toBeOnTheScreen();
  },
  FORGETFUL_TIMEOUT,
);

test('the goal form: the plan it shows is what the goal screen and Today show after saving', async () => {
  addCards(100, station, '駅', T0);
  const { plan } = await memorizationPlanResult(db, 'ja', request(), 1, { now: T0 });
  const { held90, held95, all } = plan.allWords!.chosen.milestones;
  await renderRouter(
    {
      _layout: () => <Stack />,
      index: TodayTab,
      goal: GoalRoute,
      'goal-details': GoalDetailsRoute,
      coach: () => <Text>coach</Text>,
      'study/session': () => <Text>session</Text>,
    },
    { initialUrl: '/' },
  );
  await act(async () => {});
  await testRouter.push('/goal');
  await act(async () => {});
  await fireEvent.press(screen.getByRole('checkbox', { name: '駅' }));
  // The form's own plan: the recommended time and the coach's dates.
  expect(await screen.findByTestId('outlook-milestone-90', {}, WAIT)).toHaveTextContent(
    `90% memorizedaround ${fmt(held90!.likely)}`,
  );
  expect(screen.getByRole('radio', { name: `Recommended (${plan.minutes} min)` })).toBeChecked();
  await waitFor(
    () => expect(screen.getByRole('button', { name: 'Save' })).not.toBeDisabled(),
    WAIT,
  );
  await tap('Save');
  await databaseChanged('study_plans', 'study_plan_targets', 'study_plan_cards');
  expect(screen).toHavePathname('/');
  expect(getGoal(db, 'ja')).toMatchObject({ minutesPerDay: plan.minutes, allWords: true });
  expect(await screen.findByTestId('goal-outlook', {}, WAIT)).toHaveTextContent(
    `90% around ${fmt(held90!.likely)} · every word ${period(all!)}`,
  );
  const details = await goalScreenOutlook();
  expect(details.getByTestId('outlook-all')).toHaveTextContent(
    `Every word: likely ${period(all!)}`,
  );
  expect(details.getByTestId('outlook-milestone-95')).toHaveTextContent(
    `95% memorizedaround ${period(held95!)}`, // by month (P7)
  );
});
