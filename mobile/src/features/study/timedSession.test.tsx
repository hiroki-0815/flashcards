// Task 4.5: timed sessions (3 / 5 / 10 min) and resuming after an interruption.
// Real screens, router and SQLite database; time is controlled through '@/lib/clock'.
import type { DatabaseSync } from 'node:sqlite';

import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';

import TodayTab from '@/app/(tabs)/index';
import StudySessionScreen from '@/app/study/session';
import { databaseChanged } from '@/db/testChangeListeners';
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard } from '@/features/cards/cardService';
import { getSettings, setLearningLanguage } from '@/features/settings/settingsService';

import { countReviewLogs } from './reviewStateRepository';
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
  mockClock.ms = Date.now();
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

const choose = async (label: string) => {
  await fireEvent.press(screen.getByRole('radio', { name: label }));
  await databaseChanged('app_settings');
};

describe('session length', () => {
  test('5 minutes is chosen until the learner picks another; the choice is remembered', async () => {
    addCards('改札');
    await openApp();
    expect(screen.getByRole('radio', { name: '5 min' })).toBeSelected();
    await choose('10 min');
    expect(screen.getByRole('radio', { name: '10 min' })).toBeSelected();
    expect(screen.getByRole('radio', { name: '5 min' })).not.toBeSelected();
    expect(getSettings(db).sessionMinutes).toBe(10);
  });

  test('the session counts down from the chosen length', async () => {
    addCards('改札');
    await openApp();
    await choose('3 min');
    await press('Start studying');
    expect(screen.getByTestId('time-left')).toHaveTextContent('3:00');
  });

  test('"No limit" shows no countdown and never stops the session', async () => {
    addCards('改札', '駅');
    await openApp();
    await choose('No limit');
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
    await openApp();
    await choose('3 min');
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
    await openApp();
    await choose('3 min');
    await press('Start studying');
    later(3 * MIN - 1000);
    await answerCard();
    expect(cardOnScreen()).toBe('駅');
  });

  test('"Keep going" continues with the next card and no limit', async () => {
    addCards('改札', '駅', 'ホーム');
    await openApp();
    await choose('3 min');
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
    await openApp();
    await choose('3 min');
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

  test('Today offers to continue, with the cards left', async () => {
    await studyOneThenGetInterrupted();
    const banner = screen.getByTestId('resume-banner');
    expect(within(banner).getByText('Continue where you left off')).toBeOnTheScreen();
    expect(within(banner).getByText('2 cards left')).toBeOnTheScreen();
  });

  test('Continue picks up at the next card, and the first answer is not repeated', async () => {
    await studyOneThenGetInterrupted();
    await press('Continue');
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
    await openApp();
    await choose('3 min');
    await press('Start studying');
    later(2 * MIN);
    await answerCard();
    await openApp();
    await press('Continue');
    expect(screen.getByTestId('time-left')).toHaveTextContent('1:00');
  });

  test('Discard removes the offer', async () => {
    await studyOneThenGetInterrupted();
    await press('Discard');
    await databaseChanged('study_sessions');
    expect(screen.queryByTestId('resume-banner')).toBeNull();
  });

  test('closing mid-session on purpose leaves nothing to continue', async () => {
    addCards('改札', '駅');
    await openApp();
    await press('Start studying');
    await answerCard();
    await press('Close');
    await openApp();
    expect(screen.queryByTestId('resume-banner')).toBeNull();
  });

  test('a finished session leaves nothing to continue, even if the app is closed on the finish screen', async () => {
    addCards('改札');
    await openApp();
    await press('Start studying');
    await answerCard('Easy');
    expect(screen.getByText('Done!')).toBeOnTheScreen();
    await openApp(); // app closed without tapping Close
    expect(screen.queryByTestId('resume-banner')).toBeNull();
    // Recorded as ended when the last card was answered (used for the day's stats later).
    expect(
      sqlite.prepare('SELECT ended_at IS NOT NULL AS ended FROM study_sessions').all(),
    ).toEqual([{ ended: 1 }]);
  });

  test('time up: closing the app on the time-up screen leaves nothing to continue', async () => {
    addCards('改札', '駅');
    await openApp();
    await choose('3 min');
    await press('Start studying');
    later(4 * MIN);
    await answerCard();
    expect(screen.getByText("Time's up!")).toBeOnTheScreen();
    await openApp();
    expect(screen.queryByTestId('resume-banner')).toBeNull();
  });

  test('a session not even answered once is not offered', async () => {
    addCards('改札');
    await openApp();
    await press('Start studying');
    await openApp();
    expect(screen.queryByTestId('resume-banner')).toBeNull();
  });

  test('the next day the old session is not offered', async () => {
    await studyOneThenGetInterrupted();
    later(24 * 60 * MIN);
    await openApp();
    expect(screen.queryByTestId('resume-banner')).toBeNull();
  });
});
