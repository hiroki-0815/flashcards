// Task 4.5: timed sessions (3 / 5 / 10 min) and resuming after an interruption.
// Real screens, router and SQLite database; time is controlled through '@/lib/clock'.
import type { DatabaseSync } from 'node:sqlite';

import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';

import TodayTab from '@/app/(tabs)/index';
import StudySessionScreen from '@/app/study/session';
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard } from '@/features/cards/cardService';
import {
  getSettings,
  setLearningLanguage,
  setSessionMinutes,
} from '@/features/settings/settingsService';

import { countReviewLogs } from './reviewStateRepository';
import { saveSessionProgress } from './studySessionService';
import '@/lib/i18n';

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
let sqlite: DatabaseSync;
const MIN = 60_000;
const T0 = new Date(Date.UTC(2026, 11, 3, 8));

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
  mockDb.current = db;
  setLearningLanguage(db, 'ja');
  // A fixed daytime clock: started from the real time, a run in the minutes before midnight
  // crossed into the next day (a fresh list) and failed.
  mockClock.ms = new Date(2026, 11, 4, 9, 0).getTime();
});

const later = (ms: number) => {
  mockClock.ms += ms;
};

async function openApp() {
  await renderRouter(
    { _layout: () => <Stack />, index: TodayTab, 'study/session': StudySessionScreen },
    { initialUrl: '/' },
  );
  await act(async () => {});
}

const press = async (name: string) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await act(async () => {});
};
const front = () => screen.queryByTestId('card-front');
const answerCard = async (grade = 'Good') => {
  await press('Show answer');
  await press(grade);
};
const cardOnScreen = () => within(front()!).getByTestId('card-term').props.children as string;

function addCards(...terms: string[]) {
  return terms.map((term, i) => createCard(db, { term }, new Date(T0.getTime() + i * MIN)));
}

/** The session length, as chosen in Settings (before Today opens). */
const choose = (minutes: 3 | null) => setSessionMinutes(db, minutes);

describe('session length', () => {
  test('"Until done" until the learner picks a length in Settings; Today has no length picker', async () => {
    addCards('改札');
    await openApp();
    expect(getSettings(db).sessionMinutes).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    await press('Start studying');
    expect(screen.queryByTestId('time-left')).toBeNull();
  });

  test('the session counts down from the chosen length', async () => {
    addCards('改札');
    choose(3);
    await openApp();
    await press('Start studying');
    expect(screen.getByTestId('time-left')).toHaveTextContent('3:00');
  });

  test('"Until done" shows no countdown and never stops the session', async () => {
    addCards('改札', '駅');
    choose(3);
    choose(null);
    await openApp();
    await press('Start studying');
    expect(screen.queryByTestId('time-left')).toBeNull();
    later(60 * MIN);
    await answerCard();
    expect(cardOnScreen()).toBe('駅');
  });
});

describe('when time is up', () => {
  test('the card on screen is finished first, then the time-up screen', async () => {
    addCards('改札', '駅', 'ホーム');
    choose(3);
    await openApp();
    await press('Start studying');
    await answerCard();
    later(3 * MIN); // time runs out while 駅 is showing
    expect(cardOnScreen()).toBe('駅'); // not cut off mid-card
    await answerCard();
    expect(screen.getByText("Time's up!")).toBeOnTheScreen();
    expect(screen.getByText('You went through 2 cards.')).toBeOnTheScreen();
  });

  test('before the time is up, the session goes on', async () => {
    addCards('改札', '駅');
    choose(3);
    await openApp();
    await press('Start studying');
    later(3 * MIN - 1000);
    await answerCard();
    expect(cardOnScreen()).toBe('駅');
  });

  test('"Keep going" continues with the next card and no limit', async () => {
    addCards('改札', '駅', 'ホーム');
    choose(3);
    await openApp();
    await press('Start studying');
    later(4 * MIN);
    await answerCard();
    await press('Keep going');
    expect(cardOnScreen()).toBe('駅');
    expect(screen.queryByTestId('time-left')).toBeNull();
    later(30 * MIN);
    await answerCard();
    expect(cardOnScreen()).toBe('ホーム');
  });

  test('time in the background does not count', async () => {
    let onChange: (state: AppStateStatus) => void = () => {};
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      onChange = listener;
      return { remove: () => {} };
    });
    addCards('改札', '駅', 'ホーム');
    choose(3);
    await openApp();
    await press('Start studying');
    later(MIN);
    await act(async () => onChange('background')); // phone in the pocket for 20 minutes
    later(20 * MIN);
    await act(async () => onChange('active'));
    await answerCard();
    expect(cardOnScreen()).toBe('駅'); // only 1 minute used: still going
    jest.restoreAllMocks();
  });
});

describe('resuming after an interruption', () => {
  async function studyOneThenGetInterrupted() {
    addCards('改札', '駅', 'ホーム');
    await openApp();
    await press('Start studying');
    await answerCard();
    // The app is closed (or killed) mid-session: start it again from Today.
    await openApp();
  }

  test('Today offers to continue, with the words left', async () => {
    await studyOneThenGetInterrupted();
    expect(screen.getByRole('button', { name: 'Continue studying' })).toBeOnTheScreen();
    expect(screen.getByTestId('today-left')).toHaveTextContent('2 words left today');
  });

  test('Continue picks up at the next card, and the first answer is not repeated', async () => {
    await studyOneThenGetInterrupted();
    await press('Continue studying');
    expect(cardOnScreen()).toBe('駅');
    expect(screen.getByText('2 / 3')).toBeOnTheScreen();
    await answerCard();
    await answerCard();
    expect(screen.getByText('You went through 3 cards.')).toBeOnTheScreen();
    const ids = (sqlite.prepare('SELECT id FROM cards').all() as { id: string }[]).map((r) => r.id);
    expect(ids.map((id) => countReviewLogs(db, id))).toEqual([1, 1, 1]);
  });

  test('a resumed session keeps the time already used', async () => {
    addCards('改札', '駅', 'ホーム');
    choose(3);
    await openApp();
    await press('Start studying');
    later(2 * MIN);
    await answerCard();
    await openApp();
    await press('Continue studying');
    expect(screen.getByTestId('time-left')).toHaveTextContent('1:00');
  });

  test('closing mid-session on purpose leaves nothing to continue', async () => {
    addCards('改札', '駅');
    await openApp();
    await press('Start studying');
    await answerCard();
    await press('Close');
    await openApp();
    // Nothing to resume: Continue starts a fresh session with only the word left.
    await press('Continue studying');
    expect(screen.getByText('1 / 1')).toBeOnTheScreen();
  });

  test('a finished session leaves nothing to continue, even if the app is closed on the finish screen', async () => {
    addCards('改札');
    await openApp();
    await press('Start studying');
    await answerCard('Easy');
    expect(screen.getByText('Done for today!')).toBeOnTheScreen();
    await openApp(); // app closed without tapping Close
    expect(screen.getByTestId('today-left')).toHaveTextContent('Done for today');
    // Recorded as ended when the last card was answered (used for the day's stats later).
    expect(
      sqlite.prepare('SELECT ended_at IS NOT NULL AS ended FROM study_sessions').all(),
    ).toEqual([{ ended: 1 }]);
  });

  test('time up: closing the app on the time-up screen leaves nothing to continue', async () => {
    addCards('改札', '駅');
    choose(3);
    await openApp();
    await press('Start studying');
    later(4 * MIN);
    await answerCard();
    expect(screen.getByText("Time's up!")).toBeOnTheScreen();
    await openApp();
    await press('Continue studying');
    expect(screen.getByText('1 / 1')).toBeOnTheScreen(); // fresh: only 駅 is left
  });

  test("an interrupted folder session is not resumed from Today: today's list starts", async () => {
    const [a] = addCards('改札', '駅', 'ホーム');
    saveSessionProgress(
      db,
      {
        id: 'folder-session',
        language: 'ja',
        scope: { kind: 'folder', folderId: null },
        mode: 'due',
        purpose: 'study',
        planId: null,
        timeLimitSec: null,
        startedAt: new Date(mockClock.ms),
        cardIds: [a.id],
        position: 0,
        elapsedMs: 0,
      },
      false,
      new Date(mockClock.ms),
    );
    await openApp();
    await press('Start studying');
    expect(screen.getByText('1 / 3')).toBeOnTheScreen();
  });

  test('a word answered "Again" and then interrupted is continued, not "done for today"', async () => {
    addCards('改札');
    await openApp();
    await press('Start studying');
    await answerCard('Again');
    await openApp();
    expect(screen.queryByText('Done for today')).toBeNull();
    await press('Continue studying');
    expect(cardOnScreen()).toBe('改札');
  });

  test('a session not even answered once is not offered', async () => {
    addCards('改札');
    await openApp();
    await press('Start studying');
    await openApp();
    expect(screen.getByRole('button', { name: 'Start studying' })).toBeOnTheScreen();
  });

  test('the next day the old session is not offered', async () => {
    await studyOneThenGetInterrupted();
    later(24 * 60 * MIN);
    await openApp();
    // A new day: yesterday's session is not resumed; today's list starts fresh.
    await press('Start studying');
    expect(screen.getByText(/^1 \/ \d+$/)).toBeOnTheScreen();
  });
});
