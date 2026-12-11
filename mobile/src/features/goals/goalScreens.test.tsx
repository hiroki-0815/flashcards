// Task 7B.1 on the real screens: set a goal from Today, see today's plan, study it, edit and
// remove it. Real router and SQLite database; time is controlled through '@/lib/clock'.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { sql } from 'drizzle-orm';
import { Stack } from 'expo-router';
import { renderRouter, testRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import TodayTab from '@/app/(tabs)/index';
import GoalDetailsRoute from '@/app/goal-details';
import GoalRoute from '@/app/goal';
import StudySessionScreen from '@/app/study/session';
import { databaseChanged } from '@/db/testChangeListeners';
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, getCard } from '@/features/cards/cardService';
import { createFolder, deleteFolder } from '@/features/library/folderService';
import { setLearningLanguage, setSessionMinutes } from '@/features/settings/settingsService';
import { getProgress, gradeCard } from '@/features/study/reviewService';
import { endSession, saveSessionProgress } from '@/features/study/studySessionService';
import { listCardsWithProgress } from '@/features/study/studyQueueRepository';
import '@/lib/i18n';
import { getToastMessage, showToast } from '@/lib/toast';

import { createForecastCache } from './forecastCache';
import { addDays, toDayKey } from './goalPlan';
import { getGoal, pauseGoal, saveGoal } from './goalService';
import { planJourney, planOwnPace } from './journeyService';
import * as memorizationService from './memorizationService';
import { goalOutlook, memorizationPlanResult } from './memorizationService';
import { ReminderSync } from './components/ReminderSync';
import { fakeNotifications } from '@/lib/testNotifications';

const mockDb: { current?: Db } = {};
jest.mock('@/db/client', () => ({
  get db() {
    return mockDb.current;
  },
}));
jest.mock('expo-sqlite', () => jest.requireActual('@/db/testChangeListeners').expoSqliteMock);
const mockClock = { ms: 0 };
jest.mock('@/lib/clock', () => ({ now: () => new Date(mockClock.ms) }));

let db: Db;
const T0 = new Date(2026, 11, 4, 9, 0); // Fri 4 Dec 2026, 09:00 local
const today = toDayKey(T0);
const DAY = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  db = (await createTestDrizzle()).db;
  mockDb.current = db;
  mockClock.ms = T0.getTime();
  setLearningLanguage(db, 'ja');
});

function addCards(n: number, folderId: string | null) {
  return Array.from({ length: n }, (_, i) =>
    createCard(db, { term: `語${i}`, folderId }, new Date(T0.getTime() - 60_000 * (n - i))),
  );
}

async function openToday() {
  await renderRouter(
    {
      _layout: () => <Stack />,
      index: TodayTab,
      goal: GoalRoute,
      'goal-details': GoalDetailsRoute,
      coach: () => <Text>Study Coach</Text>,
      'study/session': StudySessionScreen,
    },
    { initialUrl: '/' },
  );
  await act(async () => {});
}

/** Today's goal card → the goal's details → "Change goal" (the form). */
async function openSavedGoalForm() {
  await fireEvent.press(screen.getByTestId('goal-place'));
  await act(async () => {});
  await press('Change goal');
  await act(async () => {});
}

/**
 * The goal form, opened directly: "Set a study goal" on Today now opens the Study Coach (its
 * own tests); the form is how a goal is changed, and its rules are tested here.
 */
const openForm = async () => {
  await testRouter.push('/goal');
};

const press = async (name: string | RegExp) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await act(async () => {});
};

test('without a goal, Today offers to set one', async () => {
  addCards(3, null);
  await openToday();
  expect(screen.getByTestId('set-goal')).toHaveTextContent(/Set a study goal/);
  expect(screen.queryByTestId('goal-card')).toBeNull();
});

// The goal form follows the coach (P5, approved 2026-12-11): every word; two modes, flexible
// (default) or by a date; the daily time is the learner's or the plan's recommendation; what
// the plan says (dates, alternatives) is the outlook's. The old busiest-day preview and its
// "fits" alternatives are for goals saved before (P6 removes them).

/** Waits until the plan is worked out (Save is enabled once the form knows its daily time). */
async function savable() {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).not.toBeDisabled(), {
    timeout: 10_000,
  });
}

test('a new goal is flexible by default: every word, no deadline, the recommended daily time', async () => {
  const station = createFolder(db, '駅', T0);
  addCards(20, station.id);
  await openToday();
  await openForm();
  await act(async () => {});
  await fireEvent.press(screen.getByRole('checkbox', { name: '駅' }));
  expect(screen.getByRole('radio', { name: 'At my own pace' })).toBeChecked();
  expect(screen.queryByTestId('goal-deadline')).toBeNull();
  await savable();
  const { plan } = await memorizationPlanResult(
    db,
    'ja',
    {
      scopes: [{ kind: 'folder', folderId: station.id }],
      words: null,
      minutesPerDay: null,
      deadline: null,
    },
    1,
    { now: T0 },
  );
  expect(screen.getByRole('radio', { name: `Recommended (${plan.minutes} min)` })).toBeChecked();
  await press('Save');
  await databaseChanged('study_plans');
  expect(screen).toHavePathname('/');
  expect(getToastMessage()).toBe('Goal set');
  expect(getGoal(db, 'ja')).toMatchObject({
    status: 'active',
    scopes: [{ kind: 'folder', folderId: station.id }],
    adaptive: true,
    deadline: null,
    minutesPerDay: plan.minutes,
    coverageTarget: 1,
    allWords: true,
  });
});

test("by a date: pick a folder, 2 weeks, save; new words at the plan's own pace", async () => {
  const station = createFolder(db, '駅', T0);
  addCards(20, station.id);
  await openToday();
  await openForm();
  await act(async () => {});
  await fireEvent.press(screen.getByRole('checkbox', { name: '駅' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'By a date' }));
  await fireEvent.press(screen.getByRole('radio', { name: '2 weeks' }));
  expect(screen.getByTestId('goal-deadline')).toHaveTextContent('by Thu, Dec 17');
  expect(screen.getByText('14 days, including today')).toBeOnTheScreen();
  // The old busiest-day preview is gone: the plan's outlook says what to expect.
  expect(screen.queryByTestId('goal-preview')).toBeNull();
  await savable();
  await press('Save');
  await databaseChanged('study_plans');
  expect(getGoal(db, 'ja')).toMatchObject({
    adaptive: false,
    deadline: addDays(today, 13),
    newWords: { kind: 'ownPace' },
    allWords: true,
  });
  const card = within(screen.getByTestId('goal-card'));
  expect(card.getByTestId('goal-place')).toHaveTextContent('駅');
});

test('by a date: the date moves a day at a time', async () => {
  addCards(10, null);
  await openToday();
  await openForm();
  await act(async () => {});
  await fireEvent.press(screen.getByRole('radio', { name: 'By a date' }));
  await fireEvent.press(screen.getByRole('radio', { name: '1 week' }));
  expect(screen.getByText('7 days, including today')).toBeOnTheScreen();
  for (let i = 0; i < 4; i++)
    await fireEvent.press(screen.getByRole('button', { name: 'One day earlier' }));
  expect(screen.getByText('3 days, including today')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'One day later' }));
  expect(screen.getByText('4 days, including today')).toBeOnTheScreen();
});

test('the deadline cannot go before today', async () => {
  addCards(2, null);
  await openToday();
  await openForm();
  await act(async () => {});
  await fireEvent.press(screen.getByRole('radio', { name: 'By a date' }));
  for (let i = 0; i < 20; i++)
    await fireEvent.press(screen.getByRole('button', { name: 'One day earlier' }));
  expect(screen.getByText('1 day, including today')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'One day earlier' })).toBeDisabled();
});

test('a place without cards shows a message and saves nothing', async () => {
  createFolder(db, '空', T0);
  addCards(2, null);
  await openToday();
  await openForm();
  await act(async () => {});
  await fireEvent.press(screen.getByRole('checkbox', { name: '空' }));
  await savable(); // a place without cards must not leave Save waiting
  await press('Save');
  expect(screen.getByRole('alert')).toHaveTextContent(/^This place has no cards yet\./);
  expect(getGoal(db, 'ja')).toBeNull();
  expect(screen).toHavePathname('/goal');
});

test("today's list carries the goal's share; there is one study button, not one per goal", async () => {
  const station = createFolder(db, '駅', T0);
  const cards = addCards(10, station.id);
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station.id }], deadline: addDays(today, 4) },
    T0,
  );
  gradeCard(db, cards[0].id, 'good', T0);
  await openToday();
  // 10 cards, 5 days: 4 days for new cards (the last for reviews), so 3 a day; 1 started.
  expect(screen.getByTestId('today-progress')).toHaveTextContent('1/3');
  expect(screen.getByTestId('today-left')).toHaveTextContent('2 words left today');
  expect(screen.queryByRole('button', { name: 'Study goal' })).toBeNull();
  // Started once is not learned yet.
  expect(screen.getByTestId('goal-learned')).toHaveTextContent('Memory established: 0 of 10');

  await press('Continue studying');
  expect(screen).toHavePathname('/study/session');
  expect(screen).toHaveSearchParams({});
});

test("when today's new cards are done, it says so", async () => {
  const cards = addCards(4, null);
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: null }], deadline: addDays(today, 1) },
    T0,
  );
  gradeCard(db, cards[0].id, 'good', T0);
  gradeCard(db, cards[1].id, 'good', T0);
  await openToday();
  expect(screen.getByTestId('today-left')).toHaveTextContent('Done for today');
});

test('falling behind shows the new daily number', async () => {
  addCards(50, null);
  saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: addDays(today, 13) }, T0);
  mockClock.ms = new Date(2026, 11, 7, 9).getTime(); // 3 days later, nothing studied
  await openToday();
  expect(screen.getByTestId('goal-status')).toHaveTextContent('Behind schedule');
  // The new daily number is today's list (details: the goal's screen).
  expect(screen.getByTestId('today-left')).toHaveTextContent('6 words left today');
});

test('after the deadline the card shows the result and offers to continue or set a new goal', async () => {
  const cards = addCards(3, null);
  saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: today }, T0);
  gradeCard(db, cards[0].id, 'easy', T0);
  mockClock.ms = new Date(2026, 11, 5, 9).getTime();
  await openToday();
  expect(screen.getByTestId('goal-status')).toHaveTextContent(
    'Goal period over: memory established for 0 of 3 words.',
  );
  expect(screen.getByRole('button', { name: /^Continue learning/ })).toBeOnTheScreen();
  await press('New goal');
  expect(screen).toHavePathname('/coach'); // new goals are made with the Study Coach
});

test('editing opens the saved goal; ending it keeps the cards', async () => {
  const station = createFolder(db, '駅', T0);
  const cards = addCards(5, station.id);
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station.id }], deadline: addDays(today, 6) },
    T0,
  );
  await openToday();
  await openSavedGoalForm();
  expect(screen.getByRole('checkbox', { name: '駅' })).toBeChecked();
  expect(screen.getByTestId('goal-deadline')).toHaveTextContent('by Thu, Dec 10');

  await press('End goal');
  await databaseChanged('study_plans');
  expect(getGoal(db, 'ja')).toBeNull();
  expect(getToastMessage()).toBe('Goal ended');
  expect(screen.getByTestId('set-goal')).toBeOnTheScreen();
  expect(cards.every((c) => getCard(db, c.id))).toBe(true);
});

test('a paused goal says so and offers to resume', async () => {
  addCards(5, null);
  saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: addDays(today, 6) }, T0);
  pauseGoal(db, 'ja', T0);
  await openToday();
  expect(screen.getByTestId('goal-status')).toHaveTextContent('Paused. Reviews continue as usual.');
  await press('Resume goal');
  await databaseChanged('study_plans');
  expect(getGoal(db, 'ja')!.status).toBe('active');
  expect(screen.getByTestId('goal-status')).toHaveTextContent('On track');
});

test('a goal whose folder was deleted says so and can be ended', async () => {
  const station = createFolder(db, '駅', T0);
  addCards(3, station.id);
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station.id }], deadline: addDays(today, 6) },
    T0,
  );
  deleteFolder(db, station.id, T0);
  await openToday();
  expect(screen.getByTestId('goal-status')).toHaveTextContent('This goal’s folder was deleted.');
  await press('End goal');
  await databaseChanged('study_plans');
  expect(getGoal(db, 'ja')).toBeNull();
  expect(screen.getByTestId('set-goal')).toBeOnTheScreen();
});

describe('goal form v2 (P6)', () => {
  async function openForm() {
    await openToday();
    // Editing goes through the goal card; a new goal opens the form directly (Today's button
    // opens the Study Coach now).
    if (getGoal(db, 'ja')) await openSavedGoalForm();
    else {
      await testRouter.push('/goal');
      await act(async () => {});
    }
  }
  const radio = (name: string) => screen.getByRole('radio', { name });
  const checkbox = (name: string) => screen.getByRole('checkbox', { name });

  test('several places: their cards add up, and both are saved', async () => {
    const station = createFolder(db, '駅', T0);
    const work = createFolder(db, '仕事', T0);
    addCards(6, station.id);
    addCards(4, work.id);
    addCards(5, null);
    await openForm();
    expect(checkbox('All cards')).toBeChecked();
    await fireEvent.press(checkbox('駅'));
    expect(checkbox('All cards')).not.toBeChecked();
    await fireEvent.press(checkbox('仕事'));
    await savable();
    await press('Save');
    await databaseChanged('study_plans');
    expect(getGoal(db, 'ja')!.scopes).toEqual([
      { kind: 'folder', folderId: station.id },
      { kind: 'folder', folderId: work.id },
    ]);
    const card = within(screen.getByTestId('goal-card'));
    expect(card.getByTestId('goal-place')).toHaveTextContent('駅 · 仕事');
  });

  test('choosing All cards again replaces the folders; unticking the last place saves nothing', async () => {
    const station = createFolder(db, '駅', T0);
    addCards(3, station.id);
    await openForm();
    await fireEvent.press(checkbox('駅'));
    await fireEvent.press(checkbox('All cards'));
    expect(checkbox('駅')).not.toBeChecked();
    expect(checkbox('All cards')).toBeChecked();
    await fireEvent.press(checkbox('駅'));
    await fireEvent.press(checkbox('駅'));
    await press('Save');
    expect(screen.getByRole('alert')).toHaveTextContent(/^This place has no cards yet\./);
    expect(getGoal(db, 'ja')).toBeNull();
  });

  test('a chosen daily time is saved as chosen; the plan is for that time', async () => {
    addCards(10, null);
    await openForm();
    await fireEvent.press(radio('15 min'));
    await savable();
    await press('Save');
    await databaseChanged('study_plans');
    expect(getGoal(db, 'ja')!.minutesPerDay).toBe(15);
  });

  test("by a date that isn't likely: the plan's later day is offered, and applying it moves the date", async () => {
    addCards(80, null);
    await openForm();
    await fireEvent.press(radio('By a date'));
    await fireEvent.press(radio('1 week'));
    await fireEvent.press(radio('5 min'));
    const deadline = addDays(today, 6);
    const { plan } = await memorizationPlanResult(
      db,
      'ja',
      { scopes: [{ kind: 'library' }], words: null, minutesPerDay: 5, deadline },
      1,
      { now: T0 },
    );
    const check = plan.deadline!;
    if (!check.estimable) throw new Error('expected an estimable check');
    expect(check.likelihood).not.toBe('likely');
    const later = check.alternatives.find((a) => a.kind === 'laterDay');
    if (!later || later.kind !== 'laterDay') throw new Error('expected a later day');
    await waitFor(() => screen.getByTestId('outlook-alt-laterDay'), { timeout: 10_000 });
    await press(/^Until /);
    await savable();
    await press('Save');
    await databaseChanged('study_plans');
    expect(getGoal(db, 'ja')!.deadline).toBe(later.day);
  });

  test('pausing and resuming from the form', async () => {
    addCards(5, null);
    saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: addDays(today, 6) }, T0);
    await openForm();
    await press('Pause goal');
    await databaseChanged('study_plans');
    expect(getGoal(db, 'ja')!.status).toBe('paused');
    expect(getToastMessage()).toBe('Goal paused');
    // Back on the goal's details.
    expect(screen.getByTestId('details-status')).toHaveTextContent(
      'Paused. Reviews continue as usual.',
    );
    await press('Change goal');
    await act(async () => {});
    await press('Resume goal');
    await databaseChanged('study_plans');
    expect(getGoal(db, 'ja')!.status).toBe('active');
    expect(getToastMessage()).toBe('Goal resumed');
  });

  test('editing shows the saved minutes and keeps reminders and the final check', async () => {
    addCards(5, null);
    saveGoal(
      db,
      'ja',
      {
        scopes: [{ kind: 'library' }],
        deadline: addDays(today, 6),
        minutesPerDay: 25,
        reminderTimes: ['07:40'],
        finalCheck: true,
      },
      T0,
    );
    await openForm();
    expect(radio('25 min')).toBeChecked(); // not a preset: shown anyway
    await fireEvent.press(radio('1 week'));
    await press('Save');
    await databaseChanged('study_plans');
    expect(getGoal(db, 'ja')).toMatchObject({
      minutesPerDay: 25,
      reminderTimes: ['07:40'],
      finalCheck: true,
    });
  });
});

describe('final check (P7)', () => {
  const lastDay = new Date(2026, 11, 6, 9).getTime(); // deadline: today + 2 = Dec 6

  async function answer(grade: string) {
    await press('Show answer');
    await press(grade);
  }

  test('turned on in the form, it is offered on the last day; one pass; the result shows', async () => {
    addCards(3, null);
    await openToday();
    await openForm();
    await act(async () => {});
    await fireEvent.press(screen.getByRole('radio', { name: 'By a date' }));
    await fireEvent.press(screen.getByRole('radio', { name: '2 weeks' }));
    for (let i = 0; i < 11; i++)
      await fireEvent.press(screen.getByRole('button', { name: 'One day earlier' }));
    expect(screen.getByText('3 days, including today')).toBeOnTheScreen();
    await fireEvent(screen.getByLabelText('Final check on the last day'), 'valueChange', true);
    await savable();
    await press('Save');
    await databaseChanged('study_plans');
    expect(getGoal(db, 'ja')!.finalCheck).toBe(true);
    expect(screen.queryByRole('button', { name: /Start the final check/ })).toBeNull();
  });

  test('on the last day: every card once ("Again" does not come back), then "recalled 2 of 3"', async () => {
    addCards(3, null);
    saveGoal(
      db,
      'ja',
      { scopes: [{ kind: 'library' }], deadline: addDays(today, 2), finalCheck: true },
      T0,
    );
    mockClock.ms = lastDay;
    await openToday();
    await press('Start the final check (3 cards)');
    expect(screen).toHavePathname('/study/session');
    expect(screen.getByText('1 / 3')).toBeOnTheScreen();
    await answer('Good');
    await answer('Again');
    await answer('Hard');
    await databaseChanged('review_logs');
    expect(screen.getByText('Final check done')).toBeOnTheScreen();
    expect(screen.getByText('You recalled 2 of 3 cards.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Study again' })).toBeNull();

    await press('Close');
    await databaseChanged('study_sessions');
    expect(screen.getByTestId('goal-final-result')).toHaveTextContent(
      'Final check: recalled 2 of 3 cards.',
    );
    expect(screen.queryByRole('button', { name: /Start the final check/ })).toBeNull();
  });

  test("the check covers only the goal's cards and has no time limit", async () => {
    const station = createFolder(db, '駅', T0);
    addCards(2, station.id);
    addCards(2, null);
    setSessionMinutes(db, 5);
    saveGoal(
      db,
      'ja',
      {
        scopes: [{ kind: 'folder', folderId: station.id }],
        deadline: addDays(today, 2),
        finalCheck: true,
      },
      T0,
    );
    mockClock.ms = lastDay;
    await openToday();
    await press('Start the final check (2 cards)');
    expect(screen.getByText('1 / 2')).toBeOnTheScreen();
    expect(screen.queryByTestId('time-left')).toBeNull();
  });

  test('turned off, nothing about a final check appears on the last day', async () => {
    addCards(3, null);
    saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: addDays(today, 2) }, T0);
    mockClock.ms = lastDay;
    await openToday();
    expect(screen.queryByRole('button', { name: /Start the final check/ })).toBeNull();
    expect(screen.queryByTestId('goal-final-result')).toBeNull();
  });
});

describe('reminders (P8)', () => {
  beforeEach(() => fakeNotifications.reset());

  async function openWithReminders() {
    await renderRouter(
      {
        _layout: () => (
          <>
            <ReminderSync />
            <Stack />
          </>
        ),
        index: TodayTab,
        goal: GoalRoute,
        'study/session': StudySessionScreen,
      },
      { initialUrl: '/' },
    );
    await act(async () => {});
  }
  const time = (label: string) => screen.getByRole('radio', { name: label });

  test('choosing a time asks for notifications once; after saving, the reminders are scheduled', async () => {
    addCards(10, null);
    await openWithReminders();
    await openForm();
    await act(async () => {});
    await fireEvent.press(time('18:00'));
    await act(async () => {});
    expect(fakeNotifications.timesAsked).toBe(1);
    expect(time('18:00')).toBeChecked();
    await fireEvent.press(time('07:30'));
    await act(async () => {});
    expect(fakeNotifications.timesAsked).toBe(1);

    await savable();
    await press('Save');
    await databaseChanged('study_plans');
    await act(async () => {});
    expect(getGoal(db, 'ja')!.reminderTimes).toEqual(['07:30', '18:00']);
    expect(fakeNotifications.scheduled.has(`study-reminder:${today}T18:00`)).toBe(true);
    expect(fakeNotifications.scheduled.has(`study-reminder:${addDays(today, 1)}T07:30`)).toBe(true);
  });

  test('if notifications are refused, no time is chosen and the form says how to turn them on', async () => {
    addCards(10, null);
    fakeNotifications.answerWhenAsked = 1;
    await openWithReminders();
    await openForm();
    await act(async () => {});
    await fireEvent.press(time('18:00'));
    await act(async () => {});
    expect(time('18:00')).not.toBeChecked();
    expect(screen.getByTestId('reminders-denied')).toHaveTextContent(
      'Notifications are off for this app.',
    );
    expect(screen.getByRole('button', { name: 'Open Settings' })).toBeOnTheScreen();
  });

  test('at most 3 times', async () => {
    addCards(10, null);
    fakeNotifications.status = 2;
    await openWithReminders();
    await openForm();
    await act(async () => {});
    for (const label of ['07:00', '12:00', '18:00', '21:00']) {
      await fireEvent.press(time(label));
      await act(async () => {});
    }
    expect(time('21:00')).not.toBeChecked();
    expect(['07:00', '12:00', '18:00'].every((l) => time(l).props.accessibilityState.checked)).toBe(
      true,
    );
  });

  test("tapping a reminder opens the goal's study", async () => {
    const station = createFolder(db, '駅', T0);
    addCards(5, station.id);
    await openWithReminders();
    // Another action (e.g. dismissing it) opens nothing.
    await act(async () => fakeNotifications.tap('study-reminder:x', '/study/session', 'dismiss'));
    expect(screen).toHavePathname('/');
    await act(async () =>
      fakeNotifications.tap('study-reminder:x', `/study/session?folder=${station.id}`),
    );
    expect(screen).toHavePathname('/study/session');
    expect(screen).toHaveSearchParams({ folder: station.id });
  });

  test("finishing today's study in the app drops today's reminder", async () => {
    addCards(10, null);
    fakeNotifications.status = 2;
    // 10 cards by tomorrow: 5 new today.
    saveGoal(
      db,
      'ja',
      { scopes: [{ kind: 'library' }], deadline: addDays(today, 1), reminderTimes: ['18:00'] },
      T0,
    );
    await openWithReminders();
    await act(async () => {});
    expect(fakeNotifications.scheduled.has(`study-reminder:${today}T18:00`)).toBe(true);

    mockClock.ms = new Date(2026, 11, 4, 9, 30).getTime();
    const cards = listCardsWithProgress(db, 'ja', null)
      .slice(0, 5)
      .map((r) => r.card.id);
    for (const id of cards) gradeCard(db, id, 'easy', new Date(mockClock.ms));
    const progress = {
      id: 's1',
      language: 'ja' as const,
      scope: { kind: 'library' as const },
      mode: 'due' as const,
      purpose: 'study' as const,
      planId: null,
      timeLimitSec: null,
      startedAt: new Date(mockClock.ms),
      cardIds: cards,
      position: 2,
      elapsedMs: 0,
    };
    saveSessionProgress(db, progress, false, new Date(mockClock.ms));
    await databaseChanged('study_sessions');
    await act(async () => {});
    // Mid-session (not ended): nothing is rescheduled yet.
    expect(fakeNotifications.scheduled.has(`study-reminder:${today}T18:00`)).toBe(true);
    endSession(db, 's1', new Date(mockClock.ms));
    await databaseChanged('study_sessions');
    await act(async () => {});
    expect(fakeNotifications.scheduled.has(`study-reminder:${today}T18:00`)).toBe(false);
    expect(fakeNotifications.scheduled.has(`study-reminder:${addDays(today, 1)}T18:00`)).toBe(true);
  });

  test('pausing the goal removes its reminders', async () => {
    addCards(10, null);
    fakeNotifications.status = 2;
    saveGoal(
      db,
      'ja',
      { scopes: [{ kind: 'library' }], deadline: addDays(today, 6), reminderTimes: ['18:00'] },
      T0,
    );
    await openWithReminders();
    await act(async () => {});
    expect(fakeNotifications.scheduled.size).toBeGreaterThan(0);
    pauseGoal(db, 'ja', T0);
    await databaseChanged('study_plans');
    await act(async () => {});
    expect(fakeNotifications.scheduled.size).toBe(0);
  });
});

describe('goal details (unified study, U4)', () => {
  async function openDetails() {
    await openToday();
    await fireEvent.press(screen.getByTestId('goal-place'));
    await act(async () => {});
  }

  test("shows today's new words and reviews, progress and the schedule, matching Today", async () => {
    const station = createFolder(db, '駅', T0);
    const cards = addCards(10, station.id);
    const old = createCard(db, { term: '前の語' }, new Date(T0.getTime() - 3 * DAY));
    gradeCard(db, old.id, 'good', new Date(T0.getTime() - 2 * DAY)); // a review due today
    saveGoal(
      db,
      'ja',
      { scopes: [{ kind: 'folder', folderId: station.id }], deadline: addDays(today, 4) },
      T0,
    );
    gradeCard(db, cards[0].id, 'good', T0); // 1 of today's 3 new words started
    await openToday();
    // Today: 2 new words and 1 review left; the review is of a word outside the goal.
    expect(screen.getByTestId('today-left')).toHaveTextContent('3 words left today');
    expect(screen.getByTestId('today-split')).toHaveTextContent(
      '2 from your goal · 1 review of other words',
    );

    await fireEvent.press(screen.getByTestId('goal-place'));
    await act(async () => {});
    expect(screen.getByTestId('details-place')).toHaveTextContent('駅');
    expect(screen.getByTestId('details-deadline')).toHaveTextContent('by Tue, Dec 8 · 5 days left');
    expect(screen.getByTestId('details-status')).toHaveTextContent('On track');
    expect(screen.getByTestId('details-new')).toHaveTextContent('New words: 1 of 3');
    // The goal's reviews apart from the rest of the library's (P5).
    expect(screen.getByTestId('details-reviews')).toHaveTextContent(
      "Reviews left: 0 of this goal's words, 1 of other words",
    );
    expect(screen.getByTestId('details-minutes')).toHaveTextContent(
      /^About \d+ minutes? remaining$/,
    );
    expect(screen.getByTestId('details-learned')).toHaveTextContent('Memory established: 0 of 10');
    expect(screen.getByTestId('details-started')).toHaveTextContent('First studied: 1 of 10');
    // One bar a day from today to the deadline.
    expect(screen.getAllByTestId('schedule-bar', { includeHiddenElements: true })).toHaveLength(5);
  });

  test("only the goal's words today: no split line, the plain review count", async () => {
    const station = createFolder(db, '駅', T0);
    const cards = addCards(10, station.id);
    gradeCard(db, cards[0].id, 'good', new Date(T0.getTime() - 2 * DAY)); // a goal review due
    saveGoal(
      db,
      'ja',
      { scopes: [{ kind: 'folder', folderId: station.id }], deadline: addDays(today, 4) },
      T0,
    );
    await openToday();
    expect(screen.queryByTestId('today-split')).toBeNull();
    await fireEvent.press(screen.getByTestId('goal-place'));
    await act(async () => {});
    expect(screen.getByTestId('details-reviews')).toHaveTextContent('1 review left');
  });

  test("more reviews due than the daily time takes: today's list and what waits are told apart", async () => {
    const station = createFolder(db, '駅', T0);
    addCards(10, station.id);
    // 80 reviews of other words due today: far more than 5 min a day can take.
    for (let i = 0; i < 80; i++) {
      const old = createCard(db, { term: `前${i}` }, new Date(T0.getTime() - 3 * DAY));
      gradeCard(db, old.id, 'good', new Date(T0.getTime() - 2 * DAY));
    }
    saveGoal(
      db,
      'ja',
      {
        scopes: [{ kind: 'folder', folderId: station.id }],
        deadline: addDays(today, 30),
        minutesPerDay: 5,
      },
      T0,
    );
    await openToday();
    const left = Number(/\d+/.exec(String(screen.getByTestId('today-left').props.children))![0]);
    expect(left).toBeLessThan(80);
    // The rest is said as waiting, never hidden or counted as today's list.
    expect(screen.getByTestId('today-waiting')).toHaveTextContent(
      /^Beyond today's study time: \d+ more reviews \(moved to later days\)$/,
    );
    await fireEvent.press(screen.getByTestId('goal-place'));
    await act(async () => {});
    expect(screen.getByTestId('details-reviews-waiting')).toBeOnTheScreen();
  });

  test('falling behind: the details give the new daily number', async () => {
    addCards(50, null);
    saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: addDays(today, 13) }, T0);
    mockClock.ms = new Date(2026, 11, 7, 9).getTime(); // 3 days later, nothing studied
    await openDetails();
    expect(screen.getByTestId('details-status')).toHaveTextContent(
      'Behind: now 6 new cards a day to finish on time',
    );
    expect(screen.getByTestId('details-new')).toHaveTextContent('New words: 0 of 6');
  });

  test('paused: no daily work or schedule, and it can be resumed here', async () => {
    addCards(5, null);
    saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: addDays(today, 6) }, T0);
    pauseGoal(db, 'ja', T0);
    await openDetails();
    expect(screen.getByTestId('details-status')).toHaveTextContent(
      'Paused. Reviews continue as usual.',
    );
    expect(screen.queryByTestId('details-new')).toBeNull();
    expect(screen.queryByTestId('details-schedule')).toBeNull();
    await press('Resume goal');
    await databaseChanged('study_plans');
    expect(getGoal(db, 'ja')!.status).toBe('active');
    expect(screen.getByTestId('details-new')).toBeOnTheScreen();
    expect(screen.getByTestId('details-schedule')).toBeOnTheScreen();
  });

  test('after the deadline: the result, no days left and no schedule', async () => {
    const cards = addCards(3, null);
    saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: today }, T0);
    gradeCard(db, cards[0].id, 'easy', T0);
    mockClock.ms = new Date(2026, 11, 5, 9).getTime();
    await openDetails();
    expect(screen.getByTestId('details-deadline')).toHaveTextContent('by Fri, Dec 4');
    expect(screen.getByTestId('details-status')).toHaveTextContent(
      /Goal period over: memory established for \d of 3 words\./,
    );
    expect(screen.queryByTestId('details-schedule')).toBeNull();
    expect(screen.queryByTestId('details-new')).toBeNull();
  });
});

describe('a goal with fewer words (C8)', () => {
  let words: ReturnType<typeof addCards>;
  let station: string;
  beforeEach(() => {
    station = createFolder(db, '駅', T0).id;
    words = addCards(10, station);
    saveGoal(
      db,
      'ja',
      {
        scopes: [{ kind: 'folder', folderId: station }],
        deadline: addDays(today, 6),
        words: words.slice(0, 4).map((w) => w.id),
      },
      T0,
    );
  });

  test('the goal card and its details say how many of the words it covers', async () => {
    await openToday();
    expect(screen.getByTestId('goal-words')).toHaveTextContent('Focusing on 4 of 10 words');
    expect(screen.getByTestId('goal-learned')).toHaveTextContent('Memory established: 0 of 4');
    await fireEvent.press(screen.getByTestId('goal-place'));
    await act(async () => {});
    expect(screen.getByTestId('details-words')).toHaveTextContent('Focusing on 4 of 10 words');
  });

  test('a whole-folder goal shows no such line', async () => {
    saveGoal(
      db,
      'ja',
      { scopes: [{ kind: 'folder', folderId: station }], deadline: addDays(today, 6), words: null },
      T0,
    );
    await openToday();
    expect(screen.queryByTestId('goal-words')).toBeNull();
  });

  test('the form keeps the words when only the deadline changes', async () => {
    await openToday();
    await openSavedGoalForm();
    expect(screen.getByTestId('goal-words')).toHaveTextContent(
      'This goal focuses on 4 of 10 words first. The rest stay for a later goal.',
    );
    await fireEvent.press(screen.getByRole('radio', { name: '2 weeks' }));
    await press('Save');
    expect(getGoal(db, 'ja')!.words).toHaveLength(4);
  });

  test('"Use every word" in the form makes it a whole-folder goal again', async () => {
    await openToday();
    await openSavedGoalForm();
    await press('Use every word');
    expect(screen.queryByTestId('goal-words')).toBeNull();
    expect(screen.getByTestId('goal-preview')).toHaveTextContent(/\(10 cards\)/);
    await press('Save');
    expect(getGoal(db, 'ja')!.words).toBeNull();
  });

  test('picking other places in the form drops the chosen words', async () => {
    addCards(3, null);
    await openToday();
    await openSavedGoalForm();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Inbox' }));
    await act(async () => {});
    expect(screen.queryByTestId('goal-words')).toBeNull();
    await press('Save');
    expect(getGoal(db, 'ja')!.words).toBeNull();
  });
});

describe('an adaptive goal (C9)', () => {
  let station: string;
  const fmt = (day: string) =>
    new Date(`${day}T12:00:00`).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  /** Saves the journey the coach offers for 120 words by Thu, Dec 10 at 5 min a day. */
  function saveJourney() {
    const scopes = [{ kind: 'folder' as const, folderId: station }];
    const journey = planJourney(
      db,
      'ja',
      { scopes, milestoneOn: addDays(today, 6), minutesPerDay: 5 },
      T0,
    )!;
    saveGoal(
      db,
      'ja',
      {
        scopes,
        words: journey.words,
        deadline: journey.finishOn,
        milestoneOn: journey.milestoneOn,
        minutesPerDay: 5,
        finalCheck: false,
      },
      T0,
    );
    return journey;
  }
  beforeEach(() => {
    station = createFolder(db, '駅', T0).id;
    addCards(120, station);
  });

  test('Today: the estimate, not a deadline; first studied and memory established; one study button', async () => {
    const journey = saveJourney();
    await openToday();
    expect(screen.getByTestId('goal-date')).toHaveTextContent(
      `Every word first studied by about ${fmt(journey.finishOn!)}`,
    );
    expect(screen.getByTestId('goal-started')).toHaveTextContent('First studied: 0 of 120');
    expect(screen.getByTestId('goal-learned')).toHaveTextContent('Memory established: 0 of 120');
    expect(screen.queryByText(/On track|behind/i)).toBeNull();
    expect(screen.getAllByRole('button', { name: /^(Start|Continue) studying$/ })).toHaveLength(1);
  });

  test('details: both steps, no days left, and no final check', async () => {
    const journey = saveJourney();
    await openToday();
    await fireEvent.press(screen.getByTestId('goal-place'));
    await act(async () => {});
    expect(screen.getByTestId('details-deadline')).toHaveTextContent(
      `Every word first studied by about ${fmt(journey.finishOn!)}`,
    );
    expect(screen.getByTestId('details-step1')).toHaveTextContent(
      `Step 1 · by Thu, Dec 10: about ${journey.milestoneWords} words first studied`,
    );
    expect(screen.getByTestId('details-step2')).toHaveTextContent(
      `Step 2 · about ${fmt(journey.finishOn!)}: all 120 words first studied`,
    );
    expect(screen.queryByText(/days? left/)).toBeNull();
    expect(screen.queryByText(/final check/i)).toBeNull();
  });

  test('with no estimate yet, it says a date will follow', async () => {
    saveJourney();
    // As when reviews fill the time all year: today's plan worked out, no estimate.
    db.run(
      sql`UPDATE study_plans SET deadline = NULL, estimated_on = ${today}, new_words_today = 0`,
    );
    await openToday();
    expect(screen.getByTestId('goal-date')).toHaveTextContent(
      'A date for first studying every word will follow as you study',
    );
    await fireEvent.press(screen.getByTestId('goal-place'));
    await act(async () => {});
    expect(screen.getByTestId('details-step2')).toHaveTextContent(
      "Step 2 · all 120 words: a date once there's room",
    );
  });

  test('the form: no deadline, final check or "No limit"; a new daily time keeps the plan adaptive', async () => {
    const journey = saveJourney();
    await openToday();
    await openSavedGoalForm();
    expect(screen.getByTestId('goal-adaptive')).toHaveTextContent(
      `Every word first studied by about ${fmt(journey.finishOn!)}` +
        'Your plan adjusts itself as you study: reviews come first, and new words are added as your daily time allows.',
    );
    expect(screen.queryByTestId('goal-deadline')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('radio', { name: 'No limit' })).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: '10 min' }));
    await press('Save');
    expect(getGoal(db, 'ja')).toMatchObject({
      deadline: null,
      milestoneOn: journey.milestoneOn,
      minutesPerDay: 10,
      finalCheck: false,
    });
    expect(getGoal(db, 'ja')!.words).toHaveLength(120);
  });

  test('saving from the form turns off a final check left on from before (no last day)', async () => {
    saveJourney();
    db.run(sql`UPDATE study_plans SET final_check = 1`);
    await openToday();
    await openSavedGoalForm();
    await press('Save');
    expect(getGoal(db, 'ja')!.finalCheck).toBe(false);
  });

  // Changed (C12, 2026-12-07): the pace is the learner's explicit choice. Other places keep
  // it at its own pace (without the journey's chosen day); choosing a deadline makes it an
  // ordinary goal, with the deadline and the final check again.
  test('the form: other places keep it at its own pace; a deadline makes it ordinary', async () => {
    addCards(3, null);
    saveJourney();
    await openToday();
    await openSavedGoalForm();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Inbox' }));
    await act(async () => {});
    expect(screen.getByTestId('goal-adaptive')).toBeTruthy();
    expect(screen.queryByTestId('goal-deadline')).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: '2 weeks' }));
    await act(async () => {});
    expect(screen.queryByTestId('goal-adaptive')).toBeNull();
    expect(screen.getByTestId('goal-deadline')).toBeTruthy();
    expect(screen.getByRole('switch')).toBeTruthy();
  });
});

describe('goal completion on Today (C10)', () => {
  let station: string;
  /** Words whose memory is established (answered "good" whenever due, from early autumn). */
  function established(n: number, prefix = '駅') {
    const start = new Date(2026, 8, 1, 9);
    const ids = Array.from(
      { length: n },
      (_, i) => createCard(db, { term: `${prefix}${i}`, folderId: station }, start).id,
    );
    let at = start;
    for (let i = 0; i < 20; i++) {
      for (const id of ids) gradeCard(db, id, 'good', at);
      const p = getProgress(db, ids[0], at);
      if (p.state === 2 && p.stability >= 21) return { ids, at };
      at = new Date(Math.max(p.due.getTime(), at.getTime() + 60_000));
    }
    throw new Error('memory never established');
  }
  const goalOn = (at: Date) => {
    mockClock.ms = at.getTime();
    saveGoal(
      db,
      'ja',
      { scopes: [{ kind: 'folder', folderId: station }], deadline: addDays(toDayKey(at), 30) },
      at,
    );
  };
  /**
   * Today, opened: reading today's list may complete the goal; the test database does not
   * announce its own writes, so the change is announced here (as the app's database does).
   */
  const showToday = async () => {
    await openToday();
    await databaseChanged('study_plans');
  };
  /** A restart: everything unmounted, then Today opened again on the same database. */
  const reopenToday = async () => {
    await cleanup();
    await showToday();
  };
  beforeEach(() => {
    station = createFolder(db, '駅', new Date(2026, 8, 1)).id;
  });

  test('every word established: Today celebrates once, still with one study button', async () => {
    const { at } = established(4);
    goalOn(at);
    await showToday();
    expect(screen.getByText('Goal achieved!')).toBeOnTheScreen();
    expect(
      screen.getByText('Memory established for all 4 words. Your reviews will keep them fresh.'),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('goal-card')).toBeNull();
    expect(screen.getAllByRole('button', { name: /studying$|Extra practice/ })).toHaveLength(1);
    await press('Close');
    await databaseChanged('study_plans');
    expect(screen.queryByTestId('goal-achieved')).toBeNull();
    // A new goal is one tap away, and the achievement stays.
    expect(screen.getByTestId('set-goal')).toBeOnTheScreen();
    expect(screen.getByTestId('last-achieved')).toHaveTextContent(/^Last goal achieved on /);
    await reopenToday();
    expect(screen.queryByTestId('goal-achieved')).toBeNull();
  });

  test('"Set your next goal" opens the Study Coach and ends the celebration', async () => {
    const { at } = established(3);
    goalOn(at);
    await showToday();
    await press('Set your next goal');
    expect(screen).toHavePathname('/coach');
    expect(getGoal(db, 'ja')).toBeNull();
    await reopenToday();
    expect(screen.queryByTestId('goal-achieved')).toBeNull();
  });

  test('not closed yet: the celebration is still there after a restart', async () => {
    const { at } = established(3);
    goalOn(at);
    await showToday();
    expect(screen.getByTestId('goal-achieved')).toBeOnTheScreen();
    await reopenToday();
    expect(screen.getByTestId('goal-achieved')).toBeOnTheScreen();
  });

  test('completed while Today is open: the celebration appears after the answer', async () => {
    const { ids, at } = established(3);
    const late = new Date(at.getTime() + 120 * DAY); // recall below 85%: not established now
    for (const id of ids.slice(1)) gradeCard(db, id, 'good', late);
    goalOn(late);
    await showToday();
    expect(screen.getByTestId('goal-card')).toBeOnTheScreen();
    expect(screen.queryByTestId('goal-achieved')).toBeNull();
    gradeCard(db, ids[0], 'good', late);
    await databaseChanged('review_states', 'review_logs');
    await databaseChanged('study_plans');
    expect(screen.getByTestId('goal-achieved')).toBeOnTheScreen();
  });

  test('90%: a short note once, the goal card stays; not again after a restart', async () => {
    const { at } = established(9);
    const extra = createCard(db, { term: '新', folderId: station }, at);
    gradeCard(db, extra.id, 'good', at);
    goalOn(at);
    await showToday();
    await databaseChanged('study_plans');
    expect(getToastMessage()).toBe("90% of your goal's words: memory established.");
    expect(screen.getByTestId('goal-card')).toBeOnTheScreen();
    expect(screen.getByTestId('goal-learned')).toHaveTextContent('Memory established: 9 of 10');
    expect(screen.getByTestId('goal-started')).toHaveTextContent('First studied: 10 of 10');
    // Shown and recorded: after a restart there is nothing left to celebrate.
    showToast('-');
    await reopenToday();
    await databaseChanged('study_plans');
    expect(getToastMessage()).toBe('-');
    expect(
      db.get<{ celebrated: number }>(
        sql`SELECT celebrated_milestone AS celebrated FROM study_plans WHERE status = 'active'`,
      ),
    ).toEqual({ celebrated: 90 });
  });

  test('the achievement stays when memory weakens later; the words keep coming back for review', async () => {
    const { ids, at } = established(3);
    goalOn(at);
    await showToday();
    await press('Close');
    const later = new Date(at.getTime() + DAY);
    mockClock.ms = later.getTime();
    for (const id of ids) gradeCard(db, id, 'again', later);
    mockClock.ms = later.getTime() + DAY; // the forgotten words come back the next day
    await reopenToday();
    expect(screen.getByTestId('last-achieved')).toBeOnTheScreen();
    expect(screen.queryByTestId('goal-achieved')).toBeNull();
    expect(screen.getByTestId('today-left')).toHaveTextContent('3 words left today');
  });
});

describe('continue learning after the deadline (C10)', () => {
  test('keeps the words, the original date and the daily time; no new deadline', async () => {
    const station = createFolder(db, '駅', T0);
    addCards(30, station.id);
    saveGoal(
      db,
      'ja',
      {
        scopes: [{ kind: 'folder', folderId: station.id }],
        deadline: addDays(today, 2),
        minutesPerDay: 10,
      },
      T0,
    );
    mockClock.ms = T0.getTime() + 5 * DAY;
    await openToday();
    await press(/^Continue learning/);
    await databaseChanged('study_plans'); // the goal saved
    await databaseChanged('study_plans'); // its day worked out by today's list (the estimate)
    expect(getToastMessage()).toBe('Continuing at 10 min a day.');
    expect(getGoal(db, 'ja')).toMatchObject({
      deadline: null,
      milestoneOn: addDays(today, 2),
      minutesPerDay: 10,
      status: 'active',
    });
    expect(getGoal(db, 'ja')!.words).toHaveLength(30);
    expect(screen.getByTestId('goal-date')).toHaveTextContent(
      /^Every word first studied by about /,
    );
    expect(screen.queryByRole('button', { name: /^Continue learning/ })).toBeNull();
  });

  test('a goal without a daily time asks how much time there is; nothing changes until picked', async () => {
    addCards(5, null);
    saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: today }, T0);
    mockClock.ms = T0.getTime() + 3 * DAY;
    await openToday();
    expect(screen.getByRole('button', { name: /^Continue learning/ })).toHaveTextContent(
      "Continue learningKeep going with the words left at your own daily time. There's no new deadline.",
    );
    await press(/^Continue learning/);
    expect(screen.getByTestId('continue-minutes')).toHaveTextContent(
      /^How much time can you study a day\?5 min10 min15 min20 min30 min45 min60 min$/,
    );
    expect(getGoal(db, 'ja')).toMatchObject({ deadline: today, minutesPerDay: null });
    await press('20 min');
    expect(getGoal(db, 'ja')).toMatchObject({
      deadline: null,
      milestoneOn: today,
      minutesPerDay: 20,
    });
    expect(getToastMessage()).toBe('Continuing at 20 min a day.');
  });

  test('on the goal screen too: the saved daily time is used in one tap', async () => {
    addCards(5, null);
    saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: today, minutesPerDay: 30 }, T0);
    mockClock.ms = T0.getTime() + 3 * DAY;
    await openToday();
    await fireEvent.press(screen.getByTestId('goal-place'));
    await act(async () => {});
    expect(screen.getByTestId('details-place')).toBeOnTheScreen();
    await press(/^Continue learning/);
    expect(screen.queryByTestId('continue-minutes')).toBeNull();
    expect(getGoal(db, 'ja')).toMatchObject({ deadline: null, minutesPerDay: 30 });
  });
});

describe('"At my own pace" goals (C12)', () => {
  let station: string;
  const scopes = () => [{ kind: 'folder' as const, folderId: station }];
  const fmt = (day: string) =>
    new Date(`${day}T12:00:00`).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  function saveOwnPace(minutesPerDay = 10) {
    const own = planOwnPace(db, 'ja', { scopes: scopes(), minutesPerDay }, T0)!;
    saveGoal(
      db,
      'ja',
      {
        scopes: scopes(),
        deadline: own.finishOn,
        adaptive: true,
        milestoneOn: null,
        minutesPerDay,
      },
      T0,
    );
    return own;
  }
  const radio = async (name: string) => {
    await fireEvent.press(screen.getByRole('radio', { name }));
    await act(async () => {});
  };
  const progressRows = () =>
    db.all(sql`SELECT card_id, reps, state, stability, due FROM review_states ORDER BY card_id`);
  const wordIds = () =>
    db.all<{ id: string }>(sql`SELECT id FROM cards ORDER BY id`).map((r) => r.id);
  beforeEach(() => {
    station = createFolder(db, '駅', T0).id;
    addCards(60, station);
  });

  test('Today: "At your own pace" and the daily time, no date; progress; one study button', async () => {
    saveOwnPace();
    await openToday();
    expect(screen.getByTestId('goal-date')).toHaveTextContent('At your own pace · 10 min a day');
    expect(screen.getByTestId('goal-started')).toHaveTextContent('First studied: 0 of 60');
    expect(screen.getByTestId('goal-learned')).toHaveTextContent('Memory established: 0 of 60');
    expect(screen.queryByText(/On track|behind|by \w{3}, \w{3} \d+/i)).toBeNull();
    expect(screen.getAllByRole('button', { name: /^(Start|Continue) studying$/ })).toHaveLength(1);
  });

  test('details: the pace, the estimated day every word is first studied; no steps, no days left', async () => {
    const own = saveOwnPace();
    await openToday();
    await fireEvent.press(screen.getByTestId('goal-place'));
    await act(async () => {});
    expect(screen.getByTestId('details-pace')).toHaveTextContent('At your own pace · 10 min a day');
    expect(screen.getByTestId('details-deadline')).toHaveTextContent(
      `Every word first studied by about ${fmt(own.finishOn!)}`,
    );
    expect(screen.queryByTestId('details-steps')).toBeNull();
    expect(screen.queryByTestId('details-step1')).toBeNull();
    expect(screen.queryByText(/days? left/)).toBeNull();
  });

  test('no estimate yet: says it will follow as the learner studies (no date shown)', async () => {
    saveOwnPace();
    // As the plan reads it when no day within a year can be worked out (worked out today).
    db.run(
      sql`UPDATE study_plans SET deadline = NULL, estimated_on = ${today}, new_words_today = 3`,
    );
    await openToday();
    expect(screen.getByTestId('goal-date')).toHaveTextContent('At your own pace · 10 min a day');
    await fireEvent.press(screen.getByTestId('goal-place'));
    await act(async () => {});
    expect(screen.getByTestId('details-deadline')).toHaveTextContent(
      'A date for first studying every word will follow as you study',
    );
  });

  test('the form: at its own pace, with its estimate; "No limit" is not offered', async () => {
    const own = saveOwnPace();
    await openToday();
    await openSavedGoalForm();
    expect(screen.getByRole('radio', { name: 'At my own pace' })).toBeChecked();
    expect(screen.getByTestId('goal-estimate')).toHaveTextContent(
      `Every word first studied by about ${fmt(own.finishOn!)}`,
    );
    expect(screen.queryByRole('radio', { name: 'No limit' })).toBeNull();
    expect(screen.queryByTestId('goal-deadline')).toBeNull();
  });

  test('switching a deadline goal to its own pace: a daily time first; progress kept', async () => {
    gradeCard(db, wordIds()[0], 'good', T0);
    saveGoal(db, 'ja', { scopes: scopes(), deadline: addDays(today, 29) }, T0); // no daily time
    const before = progressRows();
    await openToday();
    await openSavedGoalForm();
    await radio('At my own pace');
    expect(screen.getByTestId('goal-estimate')).toHaveTextContent(
      'Choose how much time you can study a day, so the plan can pace itself.',
    );
    await press('Save'); // waits for a daily time
    expect(getGoal(db, 'ja')).toMatchObject({ adaptive: false });
    await radio('15 min');
    expect(screen.getByTestId('goal-estimate')).toHaveTextContent(
      /^Every word first studied by about /,
    );
    await press('Save');
    expect(getGoal(db, 'ja')).toMatchObject({
      adaptive: true,
      milestoneOn: null,
      deadline: null,
      minutesPerDay: 15,
    });
    expect(progressRows()).toEqual(before);
  });

  test('switching back to a deadline: an ordinary goal again; progress kept', async () => {
    saveOwnPace();
    gradeCard(db, wordIds()[0], 'good', T0);
    const before = progressRows();
    await openToday();
    await openSavedGoalForm();
    await radio('1 month');
    expect(screen.getByTestId('goal-deadline')).toBeTruthy();
    await press('Save');
    expect(getGoal(db, 'ja')).toMatchObject({
      adaptive: false,
      milestoneOn: null,
      deadline: addDays(today, 29),
      minutesPerDay: 10,
    });
    expect(progressRows()).toEqual(before);
  });

  test('a journey switched to a deadline: ordinary, its chosen day dropped; progress kept', async () => {
    const journey = planJourney(
      db,
      'ja',
      { scopes: scopes(), milestoneOn: addDays(today, 3), minutesPerDay: 5 },
      T0,
    )!;
    saveGoal(
      db,
      'ja',
      {
        scopes: scopes(),
        words: journey.words,
        deadline: journey.finishOn,
        milestoneOn: journey.milestoneOn,
        minutesPerDay: 5,
      },
      T0,
    );
    gradeCard(db, wordIds()[0], 'good', T0);
    const before = progressRows();
    await openToday();
    await openSavedGoalForm();
    await radio('1 month');
    await press('Save');
    expect(getGoal(db, 'ja')).toMatchObject({
      adaptive: false,
      milestoneOn: null,
      deadline: addDays(today, 29),
    });
    expect(progressRows()).toEqual(before);
  });

  test('a journey kept at its own pace in the form keeps its chosen day', async () => {
    const journey = planJourney(
      db,
      'ja',
      { scopes: scopes(), milestoneOn: addDays(today, 3), minutesPerDay: 5 },
      T0,
    )!;
    saveGoal(
      db,
      'ja',
      {
        scopes: scopes(),
        words: journey.words,
        deadline: journey.finishOn,
        milestoneOn: journey.milestoneOn,
        minutesPerDay: 5,
      },
      T0,
    );
    await openToday();
    expect(screen.getByTestId('goal-date')).toHaveTextContent(/^Every word first studied by about/);
    await openSavedGoalForm();
    await radio('10 min');
    await press('Save');
    expect(getGoal(db, 'ja')).toMatchObject({
      adaptive: true,
      milestoneOn: journey.milestoneOn,
      minutesPerDay: 10,
    });
  });
});

describe('the memory outlook of a saved goal (M3)', () => {
  const WAIT = { timeout: 12_000 };
  const formatDay = (day: string) =>
    new Date(`${day}T12:00:00`).toLocaleDateString('en', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  /** A goal of 40 words in 駅 by 6 weeks, 20 min a day, aiming at `target`. */
  function saveStationGoal(target: 0.9 | 0.95 | 1 = 0.9) {
    const station = createFolder(db, '駅', T0);
    addCards(40, station.id);
    const deadline = addDays(today, 41);
    saveGoal(
      db,
      'ja',
      {
        scopes: [{ kind: 'folder', folderId: station.id }],
        deadline,
        minutesPerDay: 20,
        coverageTarget: target,
      },
      T0,
    );
    const engine = () =>
      goalOutlook(
        db,
        'ja',
        { scopes: [{ kind: 'folder', folderId: station.id }], minutesPerDay: 20, deadline },
        target,
        { now: new Date(mockClock.ms), cache: createForecastCache() },
      );
    return { station, deadline, engine };
  }

  test("Today's goal card: one line, the likely day for the goal's target", async () => {
    const { engine } = saveStationGoal(0.95);
    await openToday();
    const expected = await engine();
    if (expected.period.kind !== 'range') throw new Error('expected a date');
    expect(await screen.findByTestId('goal-outlook', {}, WAIT)).toHaveTextContent(
      `Memory established (95%): likely around ${formatDay(expected.period.likely)}`,
    );
  });

  test("the goal's screen: the outlook, the deadline judged, and its target", async () => {
    const { engine, deadline } = saveStationGoal();
    await openToday();
    await fireEvent.press(screen.getByTestId('goal-place'));
    await act(async () => {});
    const expected = await engine();
    if (expected.period.kind !== 'range' || !expected.deadline?.estimable) throw new Error();
    const details = within(screen.getByTestId('details-outlook'));
    expect(await details.findByTestId('outlook-likely', {}, WAIT)).toHaveTextContent(
      `Likely around ${formatDay(expected.period.likely)}`,
    );
    expect(details.getByTestId('outlook-target')).toHaveTextContent(
      'Goal: memory established for 90% of the words (36 of 40)',
    );
    expect(details.getByTestId('outlook-deadline')).toHaveTextContent(
      new RegExp(`^(Likely|Possible|Unlikely) by ${formatDay(deadline)}`),
    );
    expect(details.getByTestId('outlook-deadline')).toHaveTextContent(
      new RegExp(`^${expected.deadline.likelihood.replace(/^./, (c) => c.toUpperCase())} by`),
    );
    // Changed in the form, not here.
    expect(details.getByTestId('target-90')).toBeSelected();
    expect(details.getByTestId('target-95')).toBeDisabled();
  });

  test('a paused goal shows no outlook (nothing is being learned)', async () => {
    saveStationGoal();
    pauseGoal(db, 'ja', T0);
    await openToday();
    await act(async () => {});
    expect(screen.queryByTestId('goal-outlook')).toBeNull();
  });

  test('the form: a new target is saved; an edit that leaves it alone keeps it', async () => {
    saveStationGoal();
    await openToday();
    await openSavedGoalForm();
    const form = within(screen.getByTestId('form-outlook'));
    expect(form.getByTestId('target-90')).toBeSelected();
    await fireEvent.press(form.getByTestId('target-100'));
    await waitFor(
      () =>
        expect(form.getByTestId('outlook-target')).toHaveTextContent(
          'Goal: memory established for 100% of the words (40 of 40)',
        ),
      WAIT,
    );
    await press('Save');
    await databaseChanged('study_plans');
    expect(getGoal(db, 'ja')!.coverageTarget).toBe(1);

    // Saving returns to the goal's screen; change it again without touching the target.
    await press('Change goal');
    await press('Save');
    await databaseChanged('study_plans');
    expect(getGoal(db, 'ja')!.coverageTarget).toBe(1);
  });

  test('after studying, the outlook is worked out again once answers stop coming', async () => {
    const { engine } = saveStationGoal();
    const runs = jest.spyOn(memorizationService, 'goalOutlook'); // passes through to the engine
    await openToday();
    await fireEvent.press(screen.getByTestId('goal-place'));
    await act(async () => {});
    const shown = () => within(screen.getByTestId('details-outlook'));
    await shown().findByTestId('outlook-likely', {}, WAIT);
    const before = runs.mock.calls.length;
    expect(shown().getByTestId('outlook-first-learning')).not.toHaveTextContent(
      `Every word studied once: around ${formatDay(today)}`,
    );

    // Every word studied: the outlook must move.
    for (const { card } of listCardsWithProgress(db, 'ja', undefined)) {
      gradeCard(db, card.id, 'good', new Date(mockClock.ms));
    }
    await databaseChanged('review_logs', 'review_states');
    // (renderRouter runs on Jest's fake timers: the clock is stepped by hand.)
    // While answers keep coming, nothing is worked out…
    await act(async () => {
      jest.advanceTimersByTime(1400);
    });
    expect(runs.mock.calls.length).toBe(before);
    // …once things are quiet, the screen shows the engine's new outlook.
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    const expected = await engine();
    if (expected.period.kind !== 'range' || !expected.firstLearning) throw new Error();
    // Every word has now been studied once: the new forecast, not the old one, is shown.
    expect(expected.firstLearning.likely).toBe(today);
    await waitFor(
      () =>
        expect(shown().getByTestId('outlook-first-learning')).toHaveTextContent(
          `Every word studied once: around ${formatDay(today)}`,
        ),
      WAIT,
    );
    expect(shown().getByTestId('outlook-likely')).toHaveTextContent(
      `Likely around ${formatDay(expected.period.likely)}`,
    );
    runs.mockRestore();
  });
});
