// The coach and the goal screen agree (P4 iPhone check, 2026-12-09): right after a plan is
// saved in the coach, with no new answers and no changed input, the goal's screen shows the same
// forecast the coach recommended. Real router, database and planning engine.
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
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

import { fromDayKey, type DayKey } from '../goalPlan';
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

const fmt = (day: DayKey) =>
  fromDayKey(day)!.toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' });
const tap = async (name: string | RegExp, role: 'button' | 'checkbox' = 'button') => {
  await fireEvent.press(screen.getByRole(role, { name }));
  await act(async () => {});
};

/** Today → coach → the 駅 folder → accept the recommendation → no reminders → start → back. */
async function planAndSaveInCoach() {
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
  await tap(/^駅 · 100$/, 'checkbox');
  await tap('Use this folder');
  await waitFor(() => screen.getByRole('button', { name: /^Use \d+ min a day$/ }), WAIT);
  await tap(/^Use \d+ min a day$/);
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
        details.queryByTestId('outlook-likely') ?? details.getByTestId('outlook-period'),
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

test('an ordinary record: the goal screen shows the date the coach recommended, right after saving', async () => {
  addCards(100, station, '駅', T0);
  const { plan } = await memorizationPlanResult(db, 'ja', request(), 0.9, { now: T0 });
  expect(plan.recommendation).toBe('efficient');
  await planAndSaveInCoach();
  // Today's goal line says the same date.
  expect(await screen.findByTestId('goal-outlook', {}, WAIT)).toHaveTextContent(
    `Memory established (90%): likely around ${fmt(plan.reached!.likely)}`,
  );
  const details = await goalScreenOutlook();
  expect(details.getByTestId('outlook-likely')).toHaveTextContent(
    `Likely around ${fmt(plan.reached!.likely)}`,
  );
});

/**
 * Found on the iPhone (2026-12-09): a short record in which many reviewed words were forgotten.
 * The coach gives a typical learner's plan, labelled provisional; the goal screen, simulating the
 * learner's raw record, gave a much later date or "not within a year" with nothing changed.
 * A mandatory P5 acceptance criterion: `test.failing` keeps the bug visible and fails the moment
 * P5 fixes it, so it is then turned into a plain `test`.
 */
test.failing(
  "a short, forgetful record: the goal screen shows the coach's provisional date, labelled provisional (P5)",
  async () => {
    addCards(100, station, '駅', new Date(2026, 10, 1));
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
    const { plan, confidence } = await memorizationPlanResult(db, 'ja', request(), 0.9, {
      now: T0,
    });
    // The case itself (if these fail, the data no longer builds it: fix the data, not the check).
    expect(confidence).toBe('provisional');
    expect(plan.recommendation).toBe('usualLearner');
    const date = fmt(plan.typical!.reached!.likely);

    const cardText = await planAndSaveInCoach();
    expect(cardText).toContain(date);
    const details = await goalScreenOutlook();
    expect(details.queryByTestId('outlook-period')).toBeNull(); // no "not within a year"
    expect(details.getByTestId('outlook-likely')).toHaveTextContent(date);
    expect(details.getByTestId('outlook-note-provisional')).toBeOnTheScreen();
  },
);
