// Study Coach C3 on the real screens: router, database and planning engine are real (only the
// phone's notifications are an in-memory fake). Requirements (approved redesign): Today's "Set a
// study goal" opens the coach, which speaks first and leads with tappable options; it
// acknowledges answers with the learner's numbers; a goal that doesn't fit gets alternatives;
// earlier answers can be tapped and changed without starting over; the plan (with schedule
// and "Why this plan works") is shown in the conversation and saved only with "Start this
// plan"; then it leads to the first session. Leaving saves nothing.
import { FunctionsHttpError } from '@supabase/supabase-js';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { router, Stack } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Text } from 'react-native';

import TodayTab from '@/app/(tabs)/index';
// The old coach (removed in P6), mounted directly: the route now opens the words-first coach.
import { StudyCoachScreen as CoachRoute } from './components/StudyCoachScreen';
import GoalRoute from '@/app/goal';
import { newId } from '@/db/ids';
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { insertCard } from '@/features/cards/cardRepository';
import { createCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { setLearningLanguage } from '@/features/settings/settingsService';
import { insertNewReviewState } from '@/features/study/reviewStateRepository';
import { i18n } from '@/lib/i18n';
import { normalizeTerm } from '@/lib/text';
import { fakeNotifications } from '@/lib/testNotifications';

import { createForecastCache } from '../forecastCache';
import { addDays, toDayKey } from '../goalPlan';
import { getGoal } from '../goalService';
import { getJourneyProgress, planJourney } from '../journeyService';
import { recommendedMinutes } from '../goalChoices';
import { goalOutlook } from '../memorizationService';
import { previewGoal } from '../workloadService';

import { MAX_TYPING_MS, typingDelay } from './coachPacing';
import { READ_TIMEOUT_MS } from './interpretTyped';
const mockDb: { current?: Db } = {};
jest.mock('@/db/client', () => ({
  get db() {
    return mockDb.current;
  },
}));
jest.mock('expo-sqlite', () => jest.requireActual('@/db/testChangeListeners').expoSqliteMock);
const mockClock = { ms: new Date(2026, 11, 5, 9, 0).getTime() }; // Sat 5 Dec 2026, 09:00
jest.mock('@/lib/clock', () => ({ now: () => new Date(mockClock.ms) }));
/** The server (C4): each test sets what `interpret-goal` answers; nothing is called otherwise. */
// The coach's typing pauses (coachPacing.ts): off for most tests, so each message is there at
// once; 'chat pacing' below turns them on and steps through time.
const mockPacing = { real: false };
jest.mock('./coachPacing', () => {
  const actual = jest.requireActual<typeof import('./coachPacing')>('./coachPacing');
  return {
    ...actual,
    revealSteps: (entries: Parameters<typeof actual.revealSteps>[0]) =>
      actual
        .revealSteps(entries)
        .map((step) =>
          mockPacing.real || step.kind === 'learner' ? step : { ...step, delayMs: 0 },
        ),
  };
});
const mockServer: {
  answer: () => Promise<{ data: unknown; error: unknown }>;
  calls: { name: string; body: Record<string, unknown> }[];
} = { answer: async () => ({ data: null, error: null }), calls: [] };
jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' } } }, error: null }),
      signInAnonymously: async () => ({ data: { session: null }, error: new Error('unused') }),
    },
    functions: {
      invoke: (name: string, options?: { body?: Record<string, unknown> }) => {
        mockServer.calls.push({ name, body: options?.body ?? {} });
        return mockServer.answer();
      },
    },
  },
}));

let db: Db;
let station: string;
let food: string;
const T0 = new Date(mockClock.ms);
const today = toDayKey(T0);

/**
 * Adds n new cards to a folder, each above the last, as createCard does one by one. The first
 * goes through createCard itself (the folder checked); the rest are written by the same
 * repository functions in one transaction, so a big library (1,200 words) is ready in a
 * fraction of the time card-by-card creation takes.
 */
function addCards(n: number, folderId: string | null, prefix = '語') {
  if (n <= 0) return;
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
  mockPacing.real = false;
  db = (await createTestDrizzle()).db;
  mockDb.current = db;
  setLearningLanguage(db, 'ja');
  fakeNotifications.reset();
  mockServer.calls = [];
  mockServer.answer = async () => ({ data: null, error: null });
  station = createFolder(db, '駅', T0).id;
  food = createFolder(db, '食べ物', T0).id;
  addCards(30, station, '駅');
  addCards(40, food, '食');
  addCards(2, null, '受');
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
const coachSaid = (text: string | RegExp) =>
  expect(screen.getAllByText(text).length).toBeGreaterThan(0);

/** 駅, 2 weeks, 15 min, no reminders. */
async function choosePlan() {
  await tap(/^駅 · 30$/, 'checkbox');
  await tap('Use this folder');
  await tap('2 weeks');
  await tap('15 min');
  await tap('No reminders');
}
const preview = (placeIds: string[], deadline: string, minutes: number | null) =>
  previewGoal(
    db,
    'ja',
    {
      scopes: placeIds.map((folderId) => ({ kind: 'folder' as const, folderId })),
      deadline,
      minutesPerDay: minutes,
    },
    T0,
  );

test('"Set a study goal" opens the Study Coach, which speaks first with the learner\'s numbers', async () => {
  await openCoach();
  expect(screen).toHavePathname('/coach');
  coachSaid(
    "Hi! Let's make your study plan together. You have 72 cards, and memory is established for 0 so far.",
  );
  coachSaid('What would you like to memorize? Pick one or more folders.');
  // Options right there: every place with cards, with its count.
  expect(screen.getByRole('checkbox', { name: 'All cards · 72' })).toBeOnTheScreen();
  expect(screen.getByRole('checkbox', { name: '駅 · 30' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Pick a folder above' })).toBeDisabled();
});

test('tapping through: each answer acknowledged, the plan shown, saved only on confirm, then study', async () => {
  await openCoach();
  await tap(/^駅 · 30$/, 'checkbox');
  await tap('Use this folder');
  coachSaid('駅: 30 cards, all new.');
  coachSaid('By when would you like to know them?');

  await tap('2 weeks'); // 14 days: Fri, Dec 18
  const deadline = addDays(today, 13);
  const p = preview([station], deadline, 15);
  coachSaid(`Fri, Dec 18: 14 days, including today. That's about ${p.dailyNew} new cards a day.`);
  await tap('15 min');
  coachSaid(`15 min a day works: even the busiest day needs only about ${p.busiestMinutes} min.`);
  await tap('No reminders');
  coachSaid('No reminders. You can turn them on later.');
  coachSaid("Here's your plan. Check it, then start when you're ready.");

  expect(screen.getByTestId('plan-places')).toHaveTextContent('駅');
  expect(screen.getByTestId('plan-deadline')).toHaveTextContent('By Fri, Dec 18 · 14 days');
  expect(screen.getByTestId('plan-minutes')).toHaveTextContent('Up to 15 min a day');
  expect(screen.getByTestId('plan-new')).toHaveTextContent(
    `About ${p.dailyNew} new cards a day (30 in all)`,
  );
  expect(screen.getByTestId('plan-reviews')).toHaveTextContent(/^About \d+ reviews in all/);
  expect(screen.getByTestId('plan-busiest')).toHaveTextContent(
    `Busiest day: about ${p.busiestMinutes} min`,
  );
  expect(screen.getByTestId('plan-review-only')).toHaveTextContent(
    /^The last \d+ days are for review only$/,
  );
  expect(screen.getByTestId('plan-reminders')).toHaveTextContent('No reminders');
  // The bars are hidden from VoiceOver (the rows above say the numbers).
  expect(screen.getAllByTestId('schedule-bar', { includeHiddenElements: true })).toHaveLength(14);
  expect(getGoal(db, 'ja')).toBeNull(); // nothing saved yet

  await fireEvent.press(screen.getByTestId('coach-confirm'));
  await act(async () => {});
  expect(getGoal(db, 'ja')).toMatchObject({
    status: 'active',
    scopes: [{ kind: 'folder', folderId: station }],
    deadline,
    minutesPerDay: 15,
    reminderTimes: [],
    finalCheck: false,
  });
  coachSaid(
    new RegExp(
      `^Your plan is set! Today: ${p.days[0].newCards} new cards, about \\d+ min\\. Ready for your first session\\?$`,
    ),
  );
  expect(screen.queryByTestId('coach-confirm')).toBeNull();

  await tap('Start studying now');
  expect(screen).toHavePathname('/study/session');
  expect(screen).toHaveSearchParams({ folder: station });
});

test('several folders together; "All cards" stands alone', async () => {
  await openCoach();
  // The button says what it will do; with nothing picked it can't be tapped.
  expect(screen.getByRole('button', { name: 'Pick a folder above' })).toBeDisabled();
  await tap(/^駅 · 30$/, 'checkbox');
  expect(screen.getByRole('button', { name: 'Use this folder' })).toBeEnabled();
  await tap(/^食べ物 · 40$/, 'checkbox');
  expect(screen.getByRole('checkbox', { name: '駅 · 30' })).toBeChecked();
  await tap('All cards · 72', 'checkbox');
  expect(screen.getByRole('checkbox', { name: '駅 · 30' })).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Use all cards' })).toBeEnabled();
  await tap(/^駅 · 30$/, 'checkbox');
  await tap(/^食べ物 · 40$/, 'checkbox');
  await tap('Use these 2 folders');
  coachSaid('食べ物, 駅: 70 cards, all new.');
});

test('a goal that does not fit: explained, with alternatives that fit', async () => {
  await openCoach();
  await tap('All cards · 72', 'checkbox');
  await tap('Use all cards');
  await tap('1 week');
  await tap('5 min');
  coachSaid(/^5 min a day is a bit tight: the busiest day needs about \d+ min\.$/);
  coachSaid("Here's what would work:");
  expect(screen.getByRole('button', { name: 'Keep 5 min anyway' })).toBeOnTheScreen();
  expect(screen.queryByTestId('coach-plan')).toBeNull(); // nothing goes on until a choice
  // Every word at the learner's pace (first), or more time; each with words, time and dates.
  expect(screen.getByTestId('fix-journey')).toHaveTextContent(
    /^Keep all 72 words · learn at your own paceAbout \d+ first studied by Fri, Dec 11, the rest by about \w{3}, \w{3} \d+ · 5 min a day$/,
  );
  expect(screen.getByTestId('fix-minutes')).toHaveTextContent(
    /^Study a bit longer each day72 words · \d+ min a day · by Fri, Dec 11$/,
  );
  expect(screen.queryByText(/fewer words/)).toBeNull();
  await fireEvent.press(screen.getByTestId('fix-minutes'));
  await act(async () => {});
  coachSaid(/^\d+ min a day works: even the busiest day needs only about \d+ min\.$/);
  coachSaid('Should I remind you to study? Pick up to 3 times, or none.');
});

test('a learning journey: every word kept, both steps shown, approved once, saved as shown', async () => {
  await openCoach();
  await tap('All cards · 72', 'checkbox');
  await tap('Use all cards');
  await tap('1 week');
  await tap('5 min');
  const milestoneOn = addDays(today, 6); // Fri, Dec 11
  const expected = planJourney(
    db,
    'ja',
    { scopes: [{ kind: 'library' }], milestoneOn, minutesPerDay: 5 },
    T0,
  )!;
  const finish = (day: string) =>
    new Date(`${day}T12:00:00`).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  const offer = screen.getByTestId('fix-journey');
  expect(offer).toHaveTextContent(
    `Keep all 72 words · learn at your own paceAbout ${expected.milestoneWords} first studied by Fri, Dec 11, the rest by about ${finish(expected.finishOn!)} · 5 min a day`,
  );
  await fireEvent.press(offer);
  await act(async () => {});
  coachSaid('Keep all 72 words'); // the learner's answer
  coachSaid(
    `Let's keep all 72 words and learn at your own pace, 5 min a day. About ${expected.milestoneWords} will be first studied by Fri, Dec 11, and the rest by about ${finish(expected.finishOn!)}. I'll adjust the dates as you go.`,
  );
  expect(screen.queryByTestId('fix-journey')).toBeNull(); // it fits now: the conversation goes on
  await tap('No reminders');
  expect(screen.getByTestId('plan-step1')).toHaveTextContent(
    `Step 1 · by Fri, Dec 11: about ${expected.milestoneWords} words first studied`,
  );
  expect(screen.getByTestId('plan-step2')).toHaveTextContent(
    `Step 2 · by about ${finish(expected.finishOn!)}: all 72 words first studied`,
  );
  expect(screen.getByTestId('plan-words')).toHaveTextContent('72 words in all');
  expect(screen.getByTestId('plan-minutes')).toHaveTextContent('Up to 5 min a day');
  expect(screen.getByTestId('plan-adaptive')).toHaveTextContent(
    /^Your plan adjusts itself as you study: reviews come first, and new words are added as your time allows\. Dates are estimates\. Studying a word for the first time is only the first step; reviews establish your memory\.$/,
  );
  expect(screen.queryByTestId('plan-deadline')).toBeNull();
  // No last day, so no final check; the workload waits behind "Plan details".
  expect(screen.queryByRole('switch')).toBeNull();
  expect(screen.queryByTestId('plan-details')).toBeNull();
  await tap('Plan details');
  expect(screen.getByTestId('plan-new')).toHaveTextContent(
    `${expected.preview.dailyNew} new words today`,
  );
  expect(screen.getByTestId('plan-busiest')).toHaveTextContent(
    `Busiest day: about ${expected.preview.busiestMinutes} min`,
  );
  expect(getGoal(db, 'ja')).toBeNull(); // nothing saved before approving

  await fireEvent.press(screen.getByTestId('coach-confirm'));
  await act(async () => {});
  const goal = getGoal(db, 'ja')!;
  expect(goal).toMatchObject({
    scopes: [{ kind: 'library' }],
    deadline: null, // adaptive: no deadline, the estimate instead
    estimatedFinish: expected.finishOn,
    milestoneOn,
    minutesPerDay: 5,
  });
  expect([...goal.words!].sort()).toEqual([...expected.words].sort());
  // Step 1 on the saved journey is the number that was shown.
  expect(getJourneyProgress(db, 'ja', T0)!.milestone).toEqual({
    passed: false,
    words: expected.milestoneWords,
  });
});

test('before asking for minutes, the coach recommends a time that fits the plan', async () => {
  await openCoach();
  await tap('All cards · 72', 'checkbox');
  await tap('Use all cards');
  await tap('1 week');
  coachSaid(/^Your plan needs about \d+ min on its busiest day, so I recommend \d+ min a day\.$/);
  // Exactly one choice is marked, and taking it fits (no alternatives offered).
  const marked = screen.getAllByRole('button', { name: / · Recommended$/ });
  expect(marked).toHaveLength(1);
  await fireEvent.press(marked[0]);
  await act(async () => {});
  coachSaid(/^\d+ min a day works: even the busiest day needs only about \d+ min\.$/);
  expect(screen.queryByRole('button', { name: /anyway$/ })).toBeNull();
});

test('keeping a tight goal anyway is allowed', async () => {
  await openCoach();
  await tap('All cards · 72', 'checkbox');
  await tap('Use all cards');
  await tap('1 week');
  await tap('5 min');
  await tap('Keep 5 min anyway');
  coachSaid('Okay, keeping 5 min a day. Some days may run a little over.');
  coachSaid('Should I remind you to study? Pick up to 3 times, or none.');
});

test('a severely unrealistic plan: no recommendation above an hour, said plainly, kept only on purpose, flagged on the plan', async () => {
  addCards(1200, food, '多');
  await openCoach();
  await tap('All cards · 1272', 'checkbox');
  await tap('Use all cards');
  await tap('1 week');
  coachSaid(
    /^This plan needs about \d+ min on its busiest day\. Pick the time you really have, and I'll find a pace that fits\.$/,
  );
  expect(screen.queryByRole('button', { name: / · Recommended$/ })).toBeNull();
  await tap('5 min');
  coachSaid(
    /^5 min a day is far from enough for this plan: the busiest day needs about \d+ min, about [\d.]+ times your time\.$/,
  );
  expect(screen.getByTestId('fix-journey')).toBeOnTheScreen(); // the pace that fits comes first
  expect(screen.queryByTestId('fix-minutes')).toBeNull(); // more than an hour: not offered
  expect(screen.queryByTestId('coach-plan')).toBeNull();
  await tap('Keep 5 min anyway (most days will run over)');
  coachSaid(
    'Okay, keeping 5 min a day. Most days will need more than that, so you may fall behind. You can change the plan any time.',
  );
  await tap('No reminders');
  expect(screen.getByTestId('plan-not-fit')).toHaveTextContent(
    /^Doesn't fit 5 min a day: the busiest day needs about \d+ min$/,
  );
});

test('a plan that fits shows no warning on the plan card', async () => {
  await openCoach();
  await choosePlan();
  expect(screen.getByTestId('coach-plan')).toBeOnTheScreen();
  expect(screen.queryByTestId('plan-not-fit')).toBeNull();
});

test('tapping an earlier answer changes it without starting over; the plan is updated', async () => {
  await openCoach();
  await choosePlan();
  await fireEvent.press(
    screen.getAllByTestId('coach-answer').find((a) => /Fri, Dec 18/.test(textOf(a)))!,
  );
  await act(async () => {});
  coachSaid("Sure. What's the new deadline?");
  await tap('1 month'); // Sun, Jan 3
  coachSaid("I've updated your plan.");
  expect(screen.getByTestId('plan-deadline')).toHaveTextContent('By Sun, Jan 3 · 30 days');
  expect(screen.getByTestId('plan-places')).toHaveTextContent('駅');
  expect(screen.getByTestId('plan-minutes')).toHaveTextContent('Up to 15 min a day');
});

test('a row of the plan can be tapped to change it too', async () => {
  await openCoach();
  await choosePlan();
  await fireEvent.press(screen.getByTestId('plan-minutes'));
  await act(async () => {});
  coachSaid('Sure. How much time a day?');
  await tap('No limit');
  expect(screen.getByTestId('plan-minutes')).toHaveTextContent('No daily time limit');
});

test('a date can be picked day by day', async () => {
  await openCoach();
  await tap(/^駅 · 30$/, 'checkbox');
  await tap('Use this folder');
  await tap('Pick a date');
  expect(screen.getByTestId('deadline-picked')).toHaveTextContent('Fri, Dec 18');
  await tap('One day later');
  await tap('One day later');
  await tap('Use Sun, Dec 20');
  coachSaid(/^Sun, Dec 20: 16 days, including today\./);
});

test('reminder times ask for notifications once; they are in the plan and saved', async () => {
  await openCoach();
  await tap(/^駅 · 30$/, 'checkbox');
  await tap('Use this folder');
  await tap('2 weeks');
  await tap('15 min');
  await tap('07:30', 'checkbox');
  await tap('18:00', 'checkbox');
  await tap('Done');
  expect(fakeNotifications.timesAsked).toBe(1);
  coachSaid("I'll remind you at 07:30, 18:00 on days with cards to study.");
  expect(screen.getByTestId('plan-reminders')).toHaveTextContent('Reminders at 07:30, 18:00');
  await fireEvent.press(screen.getByTestId('coach-confirm'));
  await act(async () => {});
  expect(getGoal(db, 'ja')!.reminderTimes).toEqual(['07:30', '18:00']);
});

test('notifications refused: no times are taken, it says why, and "No reminders" still works', async () => {
  fakeNotifications.answerWhenAsked = 1;
  await openCoach();
  await tap(/^駅 · 30$/, 'checkbox');
  await tap('Use this folder');
  await tap('2 weeks');
  await tap('15 min');
  await tap('07:30', 'checkbox');
  await tap('Done');
  expect(screen.getByTestId('coach-reminders-off')).toBeOnTheScreen();
  expect(screen.queryByTestId('coach-plan')).toBeNull();
  await tap('No reminders');
  expect(screen.getByTestId('coach-plan')).toBeOnTheScreen();
});

test('"Why this plan works" opens on request, and promises nothing', async () => {
  await openCoach();
  await choosePlan();
  expect(screen.queryByTestId('coach-why')).toBeNull();
  await tap('Why this plan works');
  expect(screen.getByTestId('coach-why')).toHaveTextContent(/Spaced repetition/);
  expect(screen.getByTestId('coach-why')).toHaveTextContent(/Active recall/);
  expect(screen.getByTestId('coach-why')).toHaveTextContent(
    /follows how well you actually remember/,
  );
  expect(screen.getByTestId('coach-why')).toHaveTextContent(/No method can promise/);
});

test('the final check is a switch on the plan, and is saved', async () => {
  await openCoach();
  await choosePlan();
  await fireEvent(screen.getByLabelText('Final check on the last day'), 'valueChange', true);
  await fireEvent.press(screen.getByTestId('coach-confirm'));
  await act(async () => {});
  expect(getGoal(db, 'ja')!.finalCheck).toBe(true);
});

test('leaving before confirming saves nothing', async () => {
  await openCoach();
  await choosePlan();
  await act(async () => router.back());
  expect(screen).toHavePathname('/');
  expect(getGoal(db, 'ja')).toBeNull();
});

test('the most relevant folders first; "More…" shows the rest', async () => {
  for (let i = 0; i < 6; i++) {
    const id = createFolder(db, `F${i}`, T0).id;
    addCards(i + 1, id, `F${i}-`);
  }
  await openCoach();
  // 食べ物 (40 new), 駅 (30), then F5…F3; Inbox and F2…F0 wait behind "More…".
  expect(screen.getByRole('checkbox', { name: 'F3 · 4' })).toBeOnTheScreen();
  expect(screen.queryByRole('checkbox', { name: 'F2 · 3' })).toBeNull();
  await tap('More…');
  expect(screen.getByRole('checkbox', { name: 'F2 · 3' })).toBeOnTheScreen();
  expect(screen.getByRole('checkbox', { name: 'Inbox · 2' })).toBeOnTheScreen();
});

test('an empty library: the coach asks for cards first', async () => {
  db = (await createTestDrizzle()).db;
  mockDb.current = db;
  setLearningLanguage(db, 'ja');
  // Today offers no goal without cards; the coach can still be open when the cards are gone.
  await renderRouter(
    { _layout: () => <Stack />, coach: CoachRoute, 'card/new': () => <Text>new card</Text> },
    { initialUrl: '/coach' },
  );
  await act(async () => {});
  coachSaid(
    "Hi! Let's make your study plan together. First, add a few cards: then I can plan them for you.",
  );
  await tap('Add a card');
  expect(screen).toHavePathname('/card/new');
});

describe('typed answers (C4)', () => {
  const type = async (text: string) => {
    await fireEvent.changeText(screen.getByTestId('coach-input'), text);
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    await act(async () => {});
  };
  const toDeadline = async () => {
    await openCoach();
    await tap(/^駅 · 30$/, 'checkbox');
    await tap('Use this folder');
  };

  test('folders are tap-only: no text box on that question', async () => {
    await openCoach();
    expect(screen.queryByTestId('coach-input')).toBeNull();
    await tap(/^駅 · 30$/, 'checkbox');
    await tap('Use this folder');
    expect(screen.getByTestId('coach-input')).toBeOnTheScreen();
  });

  test('a simple typed answer is read on the phone and shown as typed', async () => {
    await toDeadline();
    await type('12月20日');
    expect(screen.getByText('12月20日')).toBeOnTheScreen(); // the learner's own words
    coachSaid(/^Sun, Dec 20: 16 days, including today\./);
    await type('15分');
    coachSaid(/^15 min a day works/);
    expect(mockServer.calls).toHaveLength(0);
  });

  test('other text is read by the AI; the folders are never sent', async () => {
    mockServer.answer = async () => ({
      data: {
        version: 5,
        action: { type: 'answer', change: { deadline: '2026-12-11', minutes: 20 } },
      },
      error: null,
    });
    await toDeadline();
    await type('来週の金曜まで、1日20分');
    expect(mockServer.calls).toHaveLength(1);
    // v5: the message with its context (the draft, the engine's facts, recent turns).
    expect(mockServer.calls[0].body).toMatchObject({
      version: 5,
      language: 'ja',
      today: '2026-12-05',
      step: 'deadline',
      draft: { foldersChosen: true },
      text: '来週の金曜まで、1日20分',
    });
    expect(JSON.stringify(mockServer.calls[0].body)).not.toMatch(/駅|食べ物/);
    // Both answers taken at once: the next question is reminders.
    coachSaid(/^Fri, Dec 11: 7 days, including today\./);
    coachSaid('Should I remind you to study? Pick up to 3 times, or none.');
  });

  test('a change typed with the plan on screen updates the plan', async () => {
    mockServer.answer = async () => ({
      data: { version: 5, action: { type: 'answer', change: { minutes: 30 } } },
      error: null,
    });
    await openCoach();
    await choosePlan();
    await type('やっぱり30分にして');
    expect(mockServer.calls[0].body.step).toBe('plan');
    expect(mockServer.calls[0].body.draft).toEqual({
      foldersChosen: true,
      deadline: addDays(today, 13),
      minutes: 15,
      reminderTimes: [],
    });
    expect(screen.getByTestId('plan-minutes')).toHaveTextContent('Up to 30 min a day');
    coachSaid("I've updated your plan.");
  });

  test('typing a folder name points to tapping; nothing is sent; tapping the folders works', async () => {
    await openCoach();
    await choosePlan();
    await type('食べ物も入れて');
    coachSaid(
      'Folders are picked by tapping, not typing. To change them, tap the folders you chose above.',
    );
    expect(mockServer.calls).toHaveLength(0);
    await fireEvent.press(screen.getByTestId('plan-places'));
    await act(async () => {});
    expect(screen.getByRole('checkbox', { name: /^食べ物 · / })).toBeOnTheScreen();
  });

  test('not understood: it says so, asks again, and the options still work', async () => {
    mockServer.answer = async () => ({
      data: { version: 5, action: { type: 'unclear' } },
      error: null,
    });
    await toDeadline();
    await type('うーん');
    coachSaid("Sorry, I didn't quite get that. You can also tap an option.");
    await tap('2 weeks');
    coachSaid(/^Fri, Dec 18: 14 days/);
  });

  test('offline: it says so; the text goes back to the box, unsent; tapping still works', async () => {
    mockServer.answer = async () => {
      throw new TypeError('Network request failed');
    };
    await toDeadline();
    await type('来週の金曜');
    coachSaid(
      "I can't read typed answers while you're offline. Send it again once you're back online, or tap an option.",
    );
    expect(screen.getByTestId('coach-input')).toHaveDisplayValue('来週の金曜');
    expect(screen.queryByText('来週の金曜')).toBeNull(); // not shown as sent
    await tap('1 week');
    coachSaid(/^Fri, Dec 11: 7 days/);
  });

  test('back online, sending the same text again works; it is shown once', async () => {
    mockServer.answer = async () => {
      throw new TypeError('Network request failed');
    };
    await toDeadline();
    await type('来週の金曜');
    mockServer.answer = async () => ({
      data: { version: 5, action: { type: 'answer', change: { deadline: '2026-12-11' } } },
      error: null,
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    await act(async () => {});
    coachSaid(/^Fri, Dec 11: 7 days/);
    expect(screen.getAllByText('来週の金曜')).toHaveLength(1);
    expect(screen.getByTestId('coach-input')).toHaveDisplayValue('');
    expect(mockServer.calls).toHaveLength(2);
  });

  test('the AI in trouble (or the daily limit): same recovery, the text stays to send later', async () => {
    mockServer.answer = async () => ({
      data: null,
      error: new FunctionsHttpError(
        new Response(JSON.stringify({ error: { code: 'ai/unavailable' } }), { status: 503 }),
      ),
    });
    await toDeadline();
    await type('来週の金曜');
    coachSaid("I can't read typed answers right now. Try again later, or tap an option.");
    expect(screen.getByTestId('coach-input')).toHaveDisplayValue('来週の金曜');
  });

  test('no answer in 15 s: it says so, the text comes back, and a late answer changes nothing', async () => {
    let reply: (v: { data: unknown; error: null }) => void = () => {};
    mockServer.answer = () => new Promise((resolve) => (reply = resolve));
    await toDeadline();
    jest.useFakeTimers();
    try {
      await type('来週の金曜');
      expect(screen.getByTestId('coach-reading')).toBeOnTheScreen();
      expect(screen.getByTestId('coach-input')).not.toBeEnabled();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(READ_TIMEOUT_MS);
      });
      expect(screen.queryByTestId('coach-reading')).toBeNull();
      coachSaid('That took too long. Send it again, or tap an option.');
      expect(screen.getByTestId('coach-input')).toHaveDisplayValue('来週の金曜');
      expect(screen.getByTestId('coach-input')).toBeEnabled();
      await act(async () =>
        reply({
          data: { version: 5, action: { type: 'answer', change: { deadline: '2026-12-11' } } },
          error: null,
        }),
      );
      expect(screen.queryByText(/^Fri, Dec 11/)).toBeNull();
    } finally {
      jest.useRealTimers();
    }
    await tap('2 weeks');
    coachSaid(/^Fri, Dec 18: 14 days/);
  });

  test('sent twice at once (a double tap): read once', async () => {
    mockServer.answer = () => new Promise(() => {});
    await toDeadline();
    const input = screen.getByTestId('coach-input');
    await fireEvent.changeText(input, '来週の金曜');
    await act(async () => {
      input.props.onSubmitEditing();
      input.props.onSubmitEditing();
    });
    expect(mockServer.calls).toHaveLength(1);
  });

  test('while the AI reads, earlier answers wait too; afterwards they can be changed', async () => {
    let reply: (v: { data: unknown; error: null }) => void = () => {};
    mockServer.answer = () => new Promise((resolve) => (reply = resolve));
    await toDeadline();
    await type('来週の金曜');
    const placeAnswer = () => screen.getAllByTestId('coach-answer')[0];
    expect(placeAnswer()).toBeDisabled();
    await act(async () =>
      reply({
        data: { version: 5, action: { type: 'answer', change: { deadline: '2026-12-11' } } },
        error: null,
      }),
    );
    coachSaid(/^Fri, Dec 11: 7 days/); // the answer went to the question it was typed for
    expect(placeAnswer()).toBeEnabled();
  });

  test('while the AI reads, the options wait; then they come back', async () => {
    let reply: (v: { data: unknown; error: null }) => void = () => {};
    mockServer.answer = () => new Promise((resolve) => (reply = resolve));
    await toDeadline();
    await type('来週の金曜');
    expect(screen.getByTestId('coach-reading')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: '2 weeks' })).toBeNull();
    await act(async () =>
      reply({
        data: { version: 5, action: { type: 'answer', change: { deadline: '2026-12-11' } } },
        error: null,
      }),
    );
    expect(screen.queryByTestId('coach-reading')).toBeNull();
    coachSaid(/^Fri, Dec 11: 7 days/);
  });

  test('typed reminder times ask for notifications; refused, no times are taken', async () => {
    fakeNotifications.answerWhenAsked = 1;
    await toDeadline();
    await tap('2 weeks');
    await tap('15 min');
    await type('7時半');
    expect(fakeNotifications.timesAsked).toBe(1);
    coachSaid(/^Notifications are off for this app, so I can't remind you\./);
    expect(screen.queryByTestId('coach-plan')).toBeNull();
  });

  test('typed reminder times, allowed: saved with the plan', async () => {
    await toDeadline();
    await tap('2 weeks');
    await tap('15 min');
    await type('7時半と21時');
    expect(screen.getByTestId('plan-reminders')).toHaveTextContent('Reminders at 07:30, 21:00');
    await fireEvent.press(screen.getByTestId('coach-confirm'));
    await act(async () => {});
    expect(getGoal(db, 'ja')!.reminderTimes).toEqual(['07:30', '21:00']);
  });

  test('after saving, there is nothing to type', async () => {
    await openCoach();
    await choosePlan();
    await fireEvent.press(screen.getByTestId('coach-confirm'));
    await act(async () => {});
    expect(screen.queryByTestId('coach-input')).toBeNull();
  });
});

/** All text inside an element. */
function textOf(element: { props: { children?: unknown } }): string {
  const walk = (node: unknown): string =>
    typeof node === 'string' || typeof node === 'number'
      ? String(node)
      : Array.isArray(node)
        ? node.map(walk).join('')
        : node && typeof node === 'object' && 'props' in node
          ? walk((node as { props: { children?: unknown } }).props.children)
          : '';
  return walk(element.props.children);
}

describe('chat pacing', () => {
  const later = async (ms: number) => {
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
  };
  /** Lets the coach finish typing, one line's pause at a time. */
  const finishTyping = async () => {
    for (let i = 0; i < 20 && screen.queryByTestId('coach-typing'); i++) await later(MAX_TYPING_MS);
  };
  const GREETING =
    "Hi! Let's make your study plan together. You have 72 cards, and memory is established for 0 so far.";
  beforeEach(() => {
    mockPacing.real = true;
    jest.useFakeTimers();
  });
  afterEach(() => jest.useRealTimers());

  test('the coach types first: the dots, then each line, then the options', async () => {
    await openCoach();
    expect(screen.getByTestId('coach-typing')).toBeOnTheScreen();
    expect(screen.queryByText(GREETING)).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();

    await later(typingDelay(GREETING));
    expect(screen.getByText(GREETING)).toBeOnTheScreen();
    // More to say: still typing, and nothing to tap yet.
    expect(screen.getByTestId('coach-typing')).toBeOnTheScreen();
    expect(screen.queryByRole('checkbox')).toBeNull();

    await finishTyping();
    expect(screen.queryByTestId('coach-typing')).toBeNull();
    expect(screen.getByRole('checkbox', { name: /^駅 · 30$/ })).toBeOnTheScreen();
  });

  test("the learner's answer shows at once; the coach's reply is typed after it", async () => {
    await openCoach();
    await finishTyping();
    await tap(/^駅 · 30$/, 'checkbox');
    await tap('Use this folder');
    expect(screen.getAllByTestId('coach-answer').at(-1)).toHaveTextContent(/^駅/);
    expect(screen.getByTestId('coach-typing')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: '2 weeks' })).toBeNull();
    await finishTyping();
    expect(screen.queryByTestId('coach-typing')).toBeNull();
    expect(screen.getByRole('button', { name: '2 weeks' })).toBeOnTheScreen();
  });
});

describe('going back and starting over (C11)', () => {
  const type = async (text: string) => {
    await fireEvent.changeText(screen.getByTestId('coach-input'), text);
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    await act(async () => {});
  };
  const restartButton = () => screen.queryByTestId('coach-restart');

  test('"戻って" while asked for minutes: the deadline again; a new one recalculates the recommendation', async () => {
    await openCoach();
    await tap(/^駅 · 30$/, 'checkbox');
    await tap('Use this folder');
    await tap('1 month');
    expect(screen.getByRole('button', { name: '5 min · Recommended' })).toBeOnTheScreen();
    await type('戻って');
    expect(mockServer.calls).toHaveLength(0);
    expect(screen.getByText('戻って')).toBeOnTheScreen(); // shown as said
    coachSaid("Sure. What's the new deadline?");
    await tap('1 week');
    // 30 words in 7 days instead of a month: the busiest day is worked out again.
    const week = preview([station], addDays(today, 6), null).busiestMinutes;
    expect(week).not.toBe(preview([station], addDays(today, 29), null).busiestMinutes);
    const minutes = recommendedMinutes(week);
    coachSaid(
      `Your plan needs about ${week} min on its busiest day, so I recommend ${minutes} min a day.`,
    );
    expect(
      screen.getAllByRole('button', { name: `${minutes} min · Recommended` }).length,
    ).toBeGreaterThan(0);
  });

  test('from the plan, "go back": reminders again, no plan to start; answered, the plan returns as it was', async () => {
    await openCoach();
    await choosePlan();
    expect(screen.getByTestId('coach-confirm')).toBeOnTheScreen();
    await type('go back');
    coachSaid('Sure. When should I remind you?');
    expect(screen.queryByTestId('coach-confirm')).toBeNull(); // nothing half-done can be saved
    await tap('No reminders');
    expect(screen.getByTestId('plan-minutes')).toHaveTextContent('Up to 15 min a day');
    expect(screen.getByTestId('plan-places')).toHaveTextContent('駅');
    expect(getGoal(db, 'ja')).toBeNull();
  });

  test('folders are tap-only, so there is no typing (nor "back") on the first question', async () => {
    await openCoach();
    expect(screen.queryByTestId('coach-input')).toBeNull();
  });

  test('"Start over" is in the header once there is something to clear', async () => {
    await openCoach();
    expect(restartButton()).toBeNull();
    await tap(/^駅 · 30$/, 'checkbox');
    await tap('Use this folder');
    expect(restartButton()).toBeOnTheScreen();
  });

  test('start over asks first; "Keep going" picks up where it was, answers kept', async () => {
    await openCoach();
    await tap(/^駅 · 30$/, 'checkbox');
    await tap('Use this folder');
    await tap('2 weeks');
    await fireEvent.press(restartButton()!);
    await act(async () => {});
    coachSaid('Start over? Your answers so far will be cleared.');
    expect(screen.queryByRole('button', { name: '15 min' })).toBeNull();
    await tap('Keep going');
    coachSaid("Okay, let's pick up where we left off.");
    await tap('15 min'); // the minutes question again, and the answers before it kept
    await tap('No reminders');
    expect(screen.getByTestId('plan-places')).toHaveTextContent('駅');
    expect(screen.getByTestId('plan-deadline')).toHaveTextContent(/Fri, Dec 18/);
  });

  test('start over, confirmed: a fresh conversation; nothing was saved', async () => {
    await openCoach();
    await choosePlan();
    await type('最初からやり直して');
    expect(mockServer.calls).toHaveLength(0);
    coachSaid('Start over? Your answers so far will be cleared.');
    await tap('Start over');
    expect(screen.queryAllByTestId('coach-answer')).toHaveLength(0);
    expect(screen.queryByTestId('coach-plan')).toBeNull();
    expect(screen.getAllByText(/^Hi! Let's make your study plan together\./)).toHaveLength(1);
    expect(screen.getByRole('checkbox', { name: /^駅 · 30$/ })).toBeOnTheScreen();
    expect(restartButton()).toBeNull();
    expect(getGoal(db, 'ja')).toBeNull();
  });

  test('while a typed answer is read, "Start over" waits too', async () => {
    let reply: (v: { data: unknown; error: null }) => void = () => {};
    mockServer.answer = () => new Promise((resolve) => (reply = resolve));
    await openCoach();
    await tap(/^駅 · 30$/, 'checkbox');
    await tap('Use this folder');
    await type('来週の金曜');
    expect(restartButton()).toBeDisabled();
    await fireEvent.press(restartButton()!);
    await act(async () => {});
    expect(screen.queryByText('Start over? Your answers so far will be cleared.')).toBeNull();
    await act(async () =>
      reply({
        data: { version: 5, action: { type: 'answer', change: { deadline: '2026-12-11' } } },
        error: null,
      }),
    );
    coachSaid(/^Fri, Dec 11: 7 days/);
    expect(restartButton()).toBeEnabled();
  });

  test('after the plan is saved, there is nothing to start over', async () => {
    await openCoach();
    await choosePlan();
    await fireEvent.press(screen.getByTestId('coach-confirm'));
    await act(async () => {});
    expect(restartButton()).toBeNull();
  });
});

describe('recommendations on request (C11)', () => {
  const type = async (text: string) => {
    await fireEvent.changeText(screen.getByTestId('coach-input'), text);
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    await act(async () => {});
  };
  const PRESETS = [
    { days: 7, label: '1 week' },
    { days: 14, label: '2 weeks' },
    { days: 30, label: '1 month' },
  ];

  test('no deadline in mind: the time first, then a date that fits it, taken with a tap', async () => {
    await openCoach();
    await tap(/^駅 · 30$/, 'checkbox');
    await tap('Use this folder');
    await type("I don't know");
    expect(mockServer.calls).toHaveLength(0);
    coachSaid(
      "No problem. Tell me how much time you can study a day, and I'll suggest a realistic deadline.",
    );
    // No minutes recommended: there is nothing to work one out from yet.
    expect(screen.queryByRole('button', { name: / · Recommended$/ })).toBeNull();
    await tap('5 min');
    // The engine's choice: the first of the usual deadlines that fits 5 min a day.
    const fit = PRESETS.find(
      (p) => preview([station], addDays(today, p.days - 1), 5).feasibility.fits,
    )!;
    coachSaid(
      new RegExp(
        `^At 5 min a day, I'd aim for \\w{3}, \\w{3} \\d+: even the busiest day fits in your time\\.$`,
      ),
    );
    expect(screen.queryByRole('button', { name: `${fit.label} · Recommended` })).toBeOnTheScreen();
    expect(getGoal(db, 'ja')).toBeNull();
    // Nothing was chosen for the learner: the reminders come only after the tap.
    expect(
      screen.queryByText('Should I remind you to study? Pick up to 3 times, or none.'),
    ).toBeNull();
    await tap(`${fit.label} · Recommended`);
    coachSaid('Should I remind you to study? Pick up to 3 times, or none.');
    await tap('No reminders');
    expect(screen.getByTestId('plan-minutes')).toHaveTextContent('Up to 5 min a day');
    expect(screen.getByTestId('plan-deadline')).toHaveTextContent(
      new RegExp(`^By \\w{3}, \\w{3} \\d+ · ${fit.days} days$`),
    );
  });

  test('more than a month needed: that day is offered first, marked; tapped, it is the deadline', async () => {
    addCards(300, food, '多');
    await openCoach();
    await tap(/^食べ物 · 340$/, 'checkbox');
    await tap('Use this folder');
    await type('わからない');
    await tap('5 min');
    const recommended = screen.getByRole('button', { name: / · Recommended$/ });
    expect(recommended).toHaveTextContent(/^\w{3}, \w{3} \d+ · Recommended$/); // a date, not a usual choice
    await fireEvent.press(recommended);
    await act(async () => {});
    await tap('No reminders');
    await fireEvent.press(screen.getByTestId('coach-confirm'));
    await act(async () => {});
    // The engine's earliest day that fits 5 min a day: it fits, the day before does not.
    const chosen = getGoal(db, 'ja')!.deadline!;
    expect(chosen > addDays(today, 29)).toBe(true);
    expect(preview([food], chosen, 5).feasibility.fits).toBe(true);
    expect(preview([food], addDays(chosen, -1), 5).feasibility.fits).toBe(false);
  });

  test('"おすすめは？" for the minutes: the plan\'s time again; nothing chosen, answers kept', async () => {
    await openCoach();
    await tap(/^駅 · 30$/, 'checkbox');
    await tap('Use this folder');
    await tap('2 weeks');
    await type('おすすめは？');
    expect(mockServer.calls).toHaveLength(0);
    const p = preview([station], addDays(today, 13), null);
    expect(
      screen.getAllByText(
        `Your plan needs about ${p.busiestMinutes} min on its busiest day, so I recommend ${recommendedMinutes(p.busiestMinutes)} min a day.`,
      ),
    ).toHaveLength(2); // once when asked, once on request
    expect(
      screen.queryByText('Should I remind you to study? Pick up to 3 times, or none.'),
    ).toBeNull();
    await tap(`${recommendedMinutes(p.busiestMinutes)} min · Recommended`);
    coachSaid('Should I remind you to study? Pick up to 3 times, or none.');
  });

  test('with the plan on screen: "what do you recommend?" says to start it; it is not saved', async () => {
    await openCoach();
    await choosePlan();
    await type('What do you recommend?');
    coachSaid("This plan fits your time. I'd start it as it is.");
    expect(screen.getByTestId('coach-confirm')).toBeOnTheScreen();
    expect(getGoal(db, 'ja')).toBeNull();
  });
});

describe('questions and what-ifs (C11)', () => {
  const type = async (text: string) => {
    await fireEvent.changeText(screen.getByTestId('coach-input'), text);
    await fireEvent.press(screen.getByRole('button', { name: /^(Send|送信)$/ }));
    await act(async () => {});
  };
  afterEach(() => i18n.changeLanguage('en'));

  test('"Is 5 minutes enough?" on the plan: the engine\'s answer; nothing changes until "Change it"', async () => {
    await openCoach();
    await choosePlan();
    await type('Is 5 minutes enough?');
    expect(mockServer.calls).toHaveLength(0);
    const p = preview([station], addDays(today, 13), 5);
    coachSaid(
      p.feasibility.fits
        ? `At 5 min a day, it fits: the busiest day needs about ${p.busiestMinutes} min.`
        : `At 5 min a day, it doesn't fit: the busiest day needs about ${p.busiestMinutes} min.`,
    );
    coachSaid('Should I change it?');
    // The plan on screen still has 15 min; nothing saved.
    expect(screen.queryByTestId('coach-confirm')).toBeNull();
    await tap('Keep as is');
    coachSaid('OK, nothing changed.');
    expect(screen.getByTestId('plan-minutes')).toHaveTextContent('Up to 15 min a day');
    await type('20分だったら？');
    await tap('Change it');
    expect(screen.getByTestId('plan-minutes')).toHaveTextContent('Up to 20 min a day');
    expect(getGoal(db, 'ja')).toBeNull();
  });

  test("a question during a question: answered with the engine's numbers, then asked again", async () => {
    await openCoach();
    await tap(/^駅 · 30$/, 'checkbox');
    await tap('Use this folder');
    await tap('2 weeks');
    await type('How many reviews a day?');
    const p = preview([station], addDays(today, 13), null);
    coachSaid(
      `On this plan: about ${p.dailyNew} new words a day, and the busiest day needs about ${p.busiestMinutes} min with reviews.`,
    );
    expect(screen.getAllByText('How much time can you study a day?')).toHaveLength(2);
    // The minutes options are still there and work.
    await tap('15 min');
    coachSaid('Should I remind you to study? Pick up to 3 times, or none.');
  });

  test('offline: common questions are still answered (no AI call)', async () => {
    mockServer.answer = async () => {
      throw new Error('offline');
    };
    await openCoach();
    await choosePlan();
    await type('What if I miss a day?');
    coachSaid(/^Missing a day is fine: nothing is lost\./);
    await type('What is FSRS?');
    coachSaid(/^I schedule reviews with FSRS.*\(aiming for 90% recall\)/);
    expect(mockServer.calls).toHaveLength(0);
  });

  test('an unsupported question (read by the AI): a polite no, the plan stays', async () => {
    mockServer.answer = async () => ({
      data: { version: 5, action: { type: 'topic', topic: 'other' } },
      error: null,
    });
    await openCoach();
    await choosePlan();
    await type('Who won the game last night?');
    coachSaid('I can answer questions about this plan, reviews and memory, but not that one.');
    expect(screen.getByTestId('coach-confirm')).toBeOnTheScreen();
    expect(mockServer.calls).toHaveLength(1);
  });

  test('ambiguous (the AI is unsure): a short check, the preview, and the choice', async () => {
    mockServer.answer = async () => ({
      data: { version: 5, action: { type: 'whatIf', change: { minutes: 30 }, clarify: true } },
      error: null,
    });
    await openCoach();
    await choosePlan();
    await type('30ぐらいかな、どうだろう');
    coachSaid("Just to check, here's what that would mean.");
    await tap('Change it');
    expect(screen.getByTestId('plan-minutes')).toHaveTextContent('Up to 30 min a day');
  });

  test('in Japanese, with mixed-language messages', async () => {
    await i18n.changeLanguage('ja');
    await openCoach();
    await tap(/^駅 · 30$/, 'checkbox');
    await tap('このフォルダにする');
    await tap('2週間');
    await type('FSRSって何？');
    coachSaid(/^復習のタイミングは、FSRSという間隔反復の方法で決めています。/);
    await type('Is 10分 enough?');
    coachSaid('この内容に変更しますか？');
    await tap('このままにする');
    coachSaid('わかりました。変更はしていません。');
    await type('定着って what?');
    coachSaid(
      /定着」とみなします。今は\d+語のうち0語が定着しています。目標の単語がすべて定着すると、目標の達成です。$/,
    );
    expect(mockServer.calls).toHaveLength(0);
  });
});

describe('the memory outlook on the plan (M3)', () => {
  const formatDay = (day: string) =>
    new Date(`${day}T12:00:00`).toLocaleDateString('en', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  /** What the engine says for 駅 with these choices (the screen must show exactly this). */
  const engineOutlook = (deadline: string, minutes: number, target: 0.9 | 0.95 | 1 = 0.9) =>
    goalOutlook(
      db,
      'ja',
      { scopes: [{ kind: 'folder', folderId: station }], minutesPerDay: minutes, deadline },
      target,
      { now: T0, cache: createForecastCache() },
    );
  const OUTLOOK_WAIT = { timeout: 12_000 };

  test('first on the plan: when the words will likely be memorized, the target, and the deadline judged', async () => {
    await openCoach();
    await choosePlan();
    const expected = await engineOutlook(addDays(today, 13), 15);
    const likely = await screen.findByTestId('outlook-likely', {}, OUTLOOK_WAIT);
    expect(screen.getByTestId('outlook-target')).toHaveTextContent(
      'Goal: memory established for 90% of the words (27 of 30)',
    );
    if (expected.period.kind !== 'range') throw new Error('expected a date');
    expect(likely).toHaveTextContent(`Likely around ${formatDay(expected.period.likely)}`);

    // Two weeks is too short for memory to settle: unlikely, why, and a later day instead.
    const deadline = expected.deadline;
    if (!deadline?.estimable) throw new Error('expected a judged deadline');
    expect(deadline.likelihood).toBe('unlikely');
    expect(screen.getByTestId('outlook-deadline')).toHaveTextContent(
      `Unlikely by Fri, Dec 18: about ${deadline.realisticWords} words by then`,
    );
    expect(screen.getByTestId('outlook-reason')).toHaveTextContent(
      'Memory needs more days to settle. More time a day wouldn’t change much.',
    );
    const later = deadline.alternatives.find((a) => a.kind === 'laterDay');
    if (later?.kind !== 'laterDay') throw new Error('expected a later day');
    expect(screen.getByTestId('outlook-alt-laterDay')).toHaveTextContent(
      `Until ${formatDay(later.day)}: gives your memory time to settle`,
    );
    // Nothing the learner shouldn't have to read: no chances, no FSRS words.
    expect(screen.getByTestId('outlook')).not.toHaveTextContent(/%.*chance|probab|stability|FSRS/i);
  });

  test('tapping a suggested day uses it as the deadline; the outlook is worked out again', async () => {
    await openCoach();
    await choosePlan();
    await screen.findByTestId('outlook-likely', {}, OUTLOOK_WAIT);
    const expected = await engineOutlook(addDays(today, 13), 15);
    const later = expected.deadline?.estimable
      ? expected.deadline.alternatives.find((a) => a.kind === 'laterDay')
      : undefined;
    if (later?.kind !== 'laterDay') throw new Error('expected a later day');

    await fireEvent.press(screen.getByRole('button', { name: /^Until / }));
    await act(async () => {});
    expect(screen.getByTestId('plan-deadline')).toHaveTextContent(
      new RegExp(`^By ${formatDay(later.day)} · \\d+ days$`),
    );
    await waitFor(
      () =>
        expect(screen.getByTestId('outlook-deadline')).toHaveTextContent(
          new RegExp(`^(Likely|Possible) by ${formatDay(later.day)}`),
        ),
      OUTLOOK_WAIT,
    );
  });

  test('a higher target is chosen on the plan and saved with it', async () => {
    await openCoach();
    await choosePlan();
    await screen.findByTestId('outlook-likely', {}, OUTLOOK_WAIT);
    await fireEvent.press(screen.getByTestId('target-95'));
    await act(async () => {});
    await waitFor(
      () =>
        expect(screen.getByTestId('outlook-target')).toHaveTextContent(
          'Goal: memory established for 95% of the words (29 of 30)',
        ),
      OUTLOOK_WAIT,
    );
    expect(screen.getByTestId('outlook-note-highTarget')).toHaveTextContent(
      'The last few words are usually the hardest and can take much longer.',
    );
    await fireEvent.press(screen.getByTestId('coach-confirm'));
    await act(async () => {});
    expect(getGoal(db, 'ja')).toMatchObject({ coverageTarget: 0.95, minutesPerDay: 15 });
  });

  test('without a choice the plan aims at 90%', async () => {
    await openCoach();
    await choosePlan();
    await fireEvent.press(screen.getByTestId('coach-confirm'));
    await act(async () => {});
    expect(getGoal(db, 'ja')!.coverageTarget).toBe(0.9);
  });

  test('a new learner is told the outlook gets more accurate with reviews', async () => {
    await openCoach();
    await choosePlan();
    expect(
      await screen.findByTestId('outlook-note-newLearner', {}, OUTLOOK_WAIT),
    ).toHaveTextContent(
      'This gets more accurate as you review: it doesn’t know your memory well yet.',
    );
  });
});
