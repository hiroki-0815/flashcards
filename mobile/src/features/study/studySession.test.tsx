// Task 4.1: flip cards and a study session through the current library.
// Real screens, router and SQLite database.
import type { DatabaseSync } from 'node:sqlite';

import { act, fireEvent, screen, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { Stack } from 'expo-router';
import * as Speech from 'expo-speech';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import TodayTab from '@/app/(tabs)/index';
import CardDetailRoute from '@/app/card/[id]/index';
import FolderRoute from '@/app/folder/[id]/index';
import InboxScreen from '@/app/inbox';
import StudySessionScreen from '@/app/study/session';
import { databaseChanged } from '@/db/testChangeListeners';
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { setLearningLanguage } from '@/features/settings/settingsService';

import { gradeCard, getProgress } from './reviewService';
import { countReviewLogs } from './reviewStateRepository';
import '@/lib/i18n';

const mockDb: { current?: Db } = {};
jest.mock('@/db/client', () => ({
  get db() {
    return mockDb.current;
  },
}));
jest.mock('expo-sqlite', () => jest.requireActual('@/db/testChangeListeners').expoSqliteMock);

let db: Db;
let sqlite: DatabaseSync;
const T0 = new Date(Date.UTC(2026, 11, 3, 8));
const T1 = new Date(Date.UTC(2026, 11, 3, 9));
const DAY = 86_400_000;

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
  mockDb.current = db;
  setLearningLanguage(db, 'ja');
});

async function openToday(initialUrl = '/') {
  await renderRouter(
    {
      _layout: () => <Stack />,
      index: TodayTab,
      'study/session': StudySessionScreen,
      inbox: InboxScreen,
      'folder/[id]/index': FolderRoute,
      'card/[id]/index': CardDetailRoute,
      'card/new': () => <Text>New card screen</Text>,
    },
    { initialUrl },
  );
  await act(async () => {});
}

async function startStudying() {
  await openToday();
  await fireEvent.press(screen.getByRole('button', { name: 'Start studying' }));
  await act(async () => {});
  expect(screen).toHavePathname('/study/session');
}

const front = () => screen.queryByTestId('card-front');
const back = () => screen.queryByTestId('card-back');
const press = async (name: string) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await act(async () => {});
};
/** Taps an answer button. Each answer is one try at the card. */
const answer = async (grade: 'Again' | 'Hard' | 'Good' | 'Easy') => press(grade);

function addKaisatsu(now = T0) {
  return createCard(
    db,
    {
      term: '改札',
      reading: 'かいさつ',
      meaning: 'ticket gate',
      examples: [{ sentence: '改札で待ってて。', translation: 'Wait at the gate.' }],
      nuance: 'Everyday word',
    },
    now,
  );
}

describe('Today', () => {
  test("shows today's words left, the progress and one Start studying button", async () => {
    addKaisatsu();
    createCard(db, { term: '駅' });
    await openToday();
    expect(screen.getByTestId('today-left')).toHaveTextContent('2 words left today');
    expect(screen.getByTestId('today-progress')).toHaveTextContent('0/2');
    expect(screen.getByRole('progressbar', { name: '0 of 2 words studied today' })).toHaveProp(
      'accessibilityValue',
      { min: 0, max: 2, now: 0 }, // the ring starts empty
    );
    expect(screen.getAllByRole('button', { name: /studying/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Start studying' })).toBeOnTheScreen();
  });

  test('with no cards it invites adding one instead (no empty session)', async () => {
    await openToday();
    expect(screen.queryByRole('button', { name: 'Start studying' })).toBeNull();
    expect(screen.getByText('Add your first word to start studying.')).toBeOnTheScreen();
  });

  test('counts only the language being learned, and updates live', async () => {
    createCard(db, { term: 'ticket gate', language: 'en' });
    await openToday();
    expect(screen.queryByRole('button', { name: 'Start studying' })).toBeNull();
    createCard(db, { term: '駅' });
    await databaseChanged('cards');
    expect(screen.getByTestId('today-left')).toHaveTextContent('1 word left today');
  });
});

describe('Today: folders (unified study)', () => {
  test('Today has no folder list: one button for the whole day', async () => {
    const station = createFolder(db, '駅');
    createCard(db, { term: '改札', folderId: station.id });
    createCard(db, { term: 'カメラ' });
    await openToday();
    expect(screen.queryByTestId('study-place')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Study 駅' })).toBeNull();
  });

  test('a subfolder can be studied on its own from the Library; its parent covers both', async () => {
    const station = createFolder(db, '駅');
    const transfer = createFolder(db, '乗り換え', undefined, 'ja', station.id);
    createCard(db, { term: '駅前', folderId: station.id }, T0);
    createCard(db, { term: '乗車', folderId: transfer.id }, T0);
    await openToday(`/folder/${transfer.id}`);
    await press('Study');
    expect(within(front()!).getByText('乗車')).toBeOnTheScreen();
    await press('Show answer');
    await answer('Good');
    expect(screen.getByText('You went through 1 card.')).toBeOnTheScreen();
  });
});

describe('a study session', () => {
  test('the front shows only the word; the answer is hidden', async () => {
    addKaisatsu();
    await startStudying();
    expect(within(front()!).getByText('改札')).toBeOnTheScreen();
    expect(screen.getByText('1 / 1')).toBeOnTheScreen();
    expect(screen.queryByTestId('romaji')).toBeNull();
    for (const answer of ['かいさつ', 'ticket gate', '改札で待ってて。']) {
      expect(screen.queryByText(answer)).toBeNull();
    }
  });

  test('"Show answer" turns the card: reading, meaning, example and nuance appear', async () => {
    addKaisatsu();
    await startStudying();
    await press('Show answer');
    expect(front()).toBeNull();
    const answer = within(back()!);
    for (const text of [
      '改札',
      'かいさつ',
      'ticket gate',
      '改札で待ってて。',
      'Wait at the gate.',
    ]) {
      expect(answer.getByText(text)).toBeOnTheScreen();
    }
    expect(answer.getByText(/Everyday word/)).toBeOnTheScreen();
    expect(answer.getByTestId('romaji')).toHaveTextContent('kaisatsu');
  });

  test('tapping the card itself turns it, and tapping again turns it back', async () => {
    addKaisatsu();
    await startStudying();
    await fireEvent.press(screen.getByText('改札'));
    expect(back()).toBeOnTheScreen();
    await fireEvent.press(within(back()!).getByText('ticket gate'));
    expect(front()).toBeOnTheScreen();
  });

  test('a card without reading or meaning shows only what it has', async () => {
    createCard(db, { term: 'カメラ' });
    await startStudying();
    await press('Show answer');
    expect(within(back()!).getByText('カメラ')).toBeOnTheScreen();
  });

  test('Next shows the next card from its front; after the last, a finish screen', async () => {
    createCard(db, { term: '駅' }, T1);
    createCard(db, { term: '改札' }, T0); // new cards: oldest added first
    await startStudying();

    expect(within(front()!).getByText('改札')).toBeOnTheScreen();
    await press('Show answer');
    await answer('Good');
    expect(within(front()!).getByText('駅')).toBeOnTheScreen();
    expect(back()).toBeNull();

    await press('Show answer');
    await answer('Good');
    expect(screen.getByText('Done for today!')).toBeOnTheScreen();
    expect(screen.getByText('You went through 2 cards.')).toBeOnTheScreen();

    await press('Close');
    expect(screen).toHavePathname('/');
  });

  test('only active cards of the language being learned are studied', async () => {
    addKaisatsu();
    createCard(db, { term: 'ticket gate', language: 'en' });
    deleteCard(db, createCard(db, { term: '切符' }).id);
    await startStudying();
    await press('Show answer');
    await answer('Good');
    expect(screen.getByText('You went through 1 card.')).toBeOnTheScreen();
  });

  test('cards added during a session do not change it', async () => {
    addKaisatsu();
    await startStudying();
    createCard(db, { term: '駅' });
    await databaseChanged('cards');
    await press('Show answer');
    await answer('Good');
    expect(screen.getByText('You went through 1 card.')).toBeOnTheScreen();
  });

  test('the session can be closed at any time', async () => {
    addKaisatsu();
    await startStudying();
    await press('Close');
    expect(screen).toHavePathname('/');
  });
});

describe('studying one folder', () => {
  /** Studies from the given list screen and returns the words seen, in order. */
  async function studyFrom(url: string) {
    await openToday(url);
    await press('Study');
    expect(screen).toHavePathname('/study/session');
    const seen: string[] = [];
    while (front()) {
      seen.push(within(front()!).getByTestId('card-term').props.children);
      await press('Show answer');
      await answer('Good');
    }
    expect(screen.getByText('Done!')).toBeOnTheScreen();
    return seen;
  }

  test("a folder's Study goes through only that folder's cards", async () => {
    const station = createFolder(db, '駅');
    const food = createFolder(db, '食べ物');
    createCard(db, { term: '改札', folderId: station.id }, T0);
    createCard(db, { term: 'ホーム', folderId: station.id }, T1);
    createCard(db, { term: 'お茶', folderId: food.id });
    createCard(db, { term: 'カメラ' }); // Inbox
    expect(await studyFrom(`/folder/${station.id}`)).toEqual(['改札', 'ホーム']);
  });

  test("the Inbox's Study goes through only the Inbox", async () => {
    const station = createFolder(db, '駅');
    createCard(db, { term: '改札', folderId: station.id });
    createCard(db, { term: 'カメラ' });
    expect(await studyFrom('/inbox')).toEqual(['カメラ']);
  });

  test('an empty folder has no Study button', async () => {
    const station = createFolder(db, '駅');
    await openToday(`/folder/${station.id}`);
    expect(screen.queryByRole('button', { name: 'Study' })).toBeNull();
  });
});

describe('answering (Again / Hard / Good / Easy)', () => {
  test('after the flip, the four answers appear (and not before)', async () => {
    addKaisatsu();
    await startStudying();
    expect(screen.queryByRole('button', { name: 'Good' })).toBeNull();
    await press('Show answer');
    for (const grade of ['Again', 'Hard', 'Good', 'Easy']) {
      expect(screen.getByRole('button', { name: grade })).toBeOnTheScreen();
    }
  });

  test('the back of the card says which try this is', async () => {
    const card = addKaisatsu();
    // Two tries on an earlier day (words studied today are done for today).
    gradeCard(db, card.id, 'again', new Date(Date.now() - 3 * DAY));
    gradeCard(db, card.id, 'good', new Date(Date.now() - 3 * DAY + 60_000));
    await startStudying();
    await press('Show answer');
    expect(screen.getByTestId('try-number')).toHaveTextContent('Try 3');
  });

  test('an answer is saved on tap: progress moves on and the try is recorded', async () => {
    const card = addKaisatsu();
    await startStudying();
    await press('Show answer');
    await answer('Hard');
    expect(getProgress(db, card.id).reps).toBe(1);
    expect(countReviewLogs(db, card.id)).toBe(1);
    expect(screen.getByText('Done for today!')).toBeOnTheScreen();
  });

  test('closing mid-session keeps the answers already given', async () => {
    const first = addKaisatsu(T0);
    const second = createCard(db, { term: '駅' }, T1);
    await startStudying();
    await press('Show answer');
    await answer('Good');
    await press('Close');
    expect(countReviewLogs(db, first.id)).toBe(1);
    expect(countReviewLogs(db, second.id)).toBe(0);
  });
});

describe('the card screen shows how often the card was tried', () => {
  test('a new card says it was not studied yet', async () => {
    const card = addKaisatsu();
    await openToday(`/card/${card.id}`);
    expect(screen.getByText('Not studied yet')).toBeOnTheScreen();
  });

  test('tries and times forgotten are shown', async () => {
    const card = addKaisatsu();
    let now = new Date();
    gradeCard(db, card.id, 'good', now);
    for (let i = 0; i < 3; i++) {
      now = getProgress(db, card.id).due; // answer each time it is due (learned)
      gradeCard(db, card.id, 'good', now);
    }
    gradeCard(db, card.id, 'again', getProgress(db, card.id).due); // forgot once
    gradeCard(db, card.id, 'good', getProgress(db, card.id).due);
    await openToday(`/card/${card.id}`);
    expect(screen.getByTestId('card-progress')).toHaveTextContent(
      'Tried 6 times · Forgot 1 time · Last answer: Good',
    );
  });

  test('the line updates live after studying', async () => {
    const card = addKaisatsu();
    await openToday(`/card/${card.id}`);
    gradeCard(db, card.id, 'easy');
    await databaseChanged('review_states');
    expect(screen.getByTestId('card-progress')).toHaveTextContent('Tried 1 time');
  });
});

describe('today’s cards (4.4)', () => {
  /** Answers a card so it is not due again until a later day. */
  /** A word learned on an earlier day and not due for a while. */
  const learnedAway = (term: string) => {
    const card = createCard(db, { term }, T0);
    gradeCard(db, card.id, 'easy', new Date(Date.now() - DAY));
    return card;
  };

  test('a card answered "Again" comes back later in the same session', async () => {
    createCard(db, { term: '改札' }, T0);
    createCard(db, { term: '駅' }, T1);
    await startStudying();
    expect(screen.getByText('1 / 2')).toBeOnTheScreen();
    await press('Show answer');
    await answer('Again');
    expect(within(front()!).getByText('駅')).toBeOnTheScreen();
    expect(screen.getByText('2 / 3')).toBeOnTheScreen(); // the forgotten card was added back
    await press('Show answer');
    await answer('Good');
    expect(within(front()!).getByText('改札')).toBeOnTheScreen();
    await press('Show answer');
    await answer('Good');
    expect(screen.getByText('You went through 2 cards.')).toBeOnTheScreen();
  });

  test("today's list is only today's words; a known word not due waits for extra practice", async () => {
    learnedAway('改札');
    createCard(db, { term: '駅' }, T1);
    await startStudying();
    expect(within(front()!).getByText('駅')).toBeOnTheScreen();
    await press('Show answer');
    await answer('Good');
    expect(screen.getByText('Done for today!')).toBeOnTheScreen();
    expect(screen.getByText('You went through 1 card.')).toBeOnTheScreen();
    await press('Extra practice');
    expect(within(front()!).getByText('改札')).toBeOnTheScreen();
  });

  test('with nothing due, Today says the day is done and offers extra practice', async () => {
    learnedAway('改札');
    await openToday();
    expect(screen.getByTestId('today-left')).toHaveTextContent('Done for today');
    expect(screen.queryByRole('button', { name: /studying/ })).toBeNull();
    await press('Extra practice');
    expect(within(front()!).getByText('改札')).toBeOnTheScreen();
    await press('Show answer');
    await answer('Good');
    expect(getProgress(db, getCardId('改札')).reps).toBe(2); // every answer counts
    expect(screen.getByText('Done!')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Practice more' })).toBeOnTheScreen();
  });

  test('extra practice never brings new words, and says when there is nothing to practice', async () => {
    createCard(db, { term: '改札' }, T0);
    await startStudying();
    await press('Show answer');
    await answer('Easy');
    await press('Extra practice');
    // 改札 was studied today and nothing else is known yet.
    expect(front()).toBeNull();
    expect(screen.getByText('Nothing to practice yet')).toBeOnTheScreen();
  });

  test('a folder with nothing due still studies its cards', async () => {
    const station = createFolder(db, '駅');
    const card = createCard(db, { term: '改札', folderId: station.id }, T0);
    gradeCard(db, card.id, 'easy');
    createCard(db, { term: 'カメラ' }, T0); // in the Inbox, not part of this folder
    await openToday(`/folder/${station.id}`);
    await press('Study');
    expect(within(front()!).getByText('改札')).toBeOnTheScreen();
    await press('Show answer');
    await answer('Good');
    expect(screen.getByText('You went through 1 card.')).toBeOnTheScreen();
  });

  test('studying moves a word from left to studied on Today right away', async () => {
    createCard(db, { term: '改札' }, T0);
    createCard(db, { term: 'ホーム' }, T1);
    await openToday();
    gradeCard(db, getCardId('改札'), 'easy');
    await databaseChanged('review_logs');
    expect(screen.getByTestId('today-progress')).toHaveTextContent('1/2');
    expect(screen.getByRole('progressbar', { name: '1 of 2 words studied today' })).toHaveProp(
      'accessibilityValue',
      { min: 0, max: 2, now: 1 }, // the ring is half full
    );
    expect(screen.getByTestId('today-left')).toHaveTextContent('1 word left today');
    expect(screen.getByRole('button', { name: 'Continue studying' })).toBeOnTheScreen();
  });
});

function getCardId(term: string): string {
  return (sqlite.prepare('SELECT id FROM cards WHERE term = ?').get(term) as { id: string }).id;
}

describe('studying the same day again (unified study)', () => {
  test('words studied today are done for today: not on the list again', async () => {
    const card = createCard(db, { term: '改札' }, T0);
    gradeCard(db, card.id, 'again'); // studied today; due again in minutes
    await openToday();
    expect(screen.getByTestId('today-left')).toHaveTextContent('Done for today');
    expect(
      screen.getByRole('progressbar', { name: '1 of 1 words studied today' }),
    ).toBeOnTheScreen();
  });

  test('after the list, "Practice more" starts another round of extra practice', async () => {
    learnedAwayWord('改札');
    learnedAwayWord('駅');
    await openToday();
    await press('Extra practice');
    await press('Show answer');
    await answer('Good');
    await press('Show answer');
    await answer('Good');
    expect(screen.getByText('Done!')).toBeOnTheScreen();
    await press('Practice more');
    // Both were practised today: nothing left for another round.
    expect(screen.getByText('Nothing to practice yet')).toBeOnTheScreen();
  });
});

/** A word learned on an earlier day and not due for a while. */
function learnedAwayWord(term: string) {
  const card = createCard(db, { term }, T0);
  gradeCard(db, card.id, 'easy', new Date(Date.now() - DAY));
  return card;
}

describe('reading aloud and haptics (4.6)', () => {
  const said = () => jest.mocked(Speech.speak).mock.calls.map(([text, o]) => [text, o?.language]);
  beforeEach(() => jest.clearAllMocks());

  test('the front has no speaker: hearing the word would give away its reading', async () => {
    addKaisatsu();
    await startStudying();
    expect(screen.queryByRole('button', { name: /aloud/ })).toBeNull();
  });

  test('on the back, the speaker says the word by its reading in a Japanese voice', async () => {
    addKaisatsu();
    await startStudying();
    await press('Show answer');
    await press('Say “かいさつ” aloud');
    expect(said()).toEqual([['かいさつ', 'ja-JP']]);
  });

  test('each example sentence can be heard too', async () => {
    addKaisatsu();
    await startStudying();
    await press('Show answer');
    await press('Say “改札で待ってて。” aloud');
    expect(said()).toEqual([['改札で待ってて。', 'ja-JP']]);
  });

  test('tapping the speaker does not turn the card back over', async () => {
    addKaisatsu();
    await startStudying();
    await press('Show answer');
    await press('Say “かいさつ” aloud');
    expect(back()).toBeOnTheScreen();
  });

  test('an English card is said in an English voice', async () => {
    setLearningLanguage(db, 'en');
    createCard(db, { term: 'ticket gate', language: 'en' });
    await startStudying();
    await press('Show answer');
    await press('Say “ticket gate” aloud');
    expect(said()).toEqual([['ticket gate', 'en-US']]);
  });

  test('the card screen has a speaker for the word', async () => {
    const card = addKaisatsu();
    await openToday(`/card/${card.id}`);
    await press('Say “かいさつ” aloud');
    expect(said()).toEqual([['かいさつ', 'ja-JP']]);
  });

  test('a flip, each answer and the end of the session can be felt', async () => {
    addKaisatsu();
    await startStudying();
    await press('Show answer');
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
    await answer('Good');
    expect(jest.mocked(Haptics.impactAsync).mock.calls).toEqual([['light']]);
    expect(jest.mocked(Haptics.notificationAsync).mock.calls).toEqual([['success']]);
  });

  test('a tap on the card itself to flip is felt too', async () => {
    addKaisatsu();
    await startStudying();
    await fireEvent.press(front()!);
    await act(async () => {});
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
  });
});

describe('Today: streak and progress (4.7)', () => {
  const day = 24 * 60 * 60 * 1000;

  test('a fresh library invites starting a streak and shows what is waiting', async () => {
    addKaisatsu();
    createCard(db, { term: '駅' }, T1);
    await openToday();
    expect(screen.getByTestId('streak')).toHaveTextContent(/Study today to start a streak$/);
    expect(screen.getByTestId('today-progress')).toHaveTextContent('0/2');
    expect(screen.getByTestId('library-learned')).toHaveTextContent('Memory established: 0 of 2');
    expect(screen.getByTestId('today-left')).toHaveTextContent('2 words left today');
  });

  test('yesterday’s study keeps the streak, with a nudge to study today', async () => {
    const card = addKaisatsu();
    gradeCard(db, card.id, 'good', new Date(Date.now() - day));
    await openToday();
    expect(screen.getByTestId('streak')).toHaveTextContent(/1-day streak$/);
    expect(screen.getByText('Study today to keep it going')).toBeOnTheScreen();
  });

  test('after studying, the streak and today’s count go up right away', async () => {
    const card = addKaisatsu();
    gradeCard(db, card.id, 'good', new Date(Date.now() - day));
    await startStudying();
    await press('Show answer');
    await answer('Good');
    await press('Close');
    await databaseChanged('review_logs');
    expect(screen.getByTestId('streak')).toHaveTextContent(/2-day streak$/);
    expect(screen.queryByText('Study today to keep it going')).toBeNull();
    // The day's one word is done: a check mark, and the ring says 1 of 1.
    expect(screen.getByRole('progressbar', { name: '1 of 1 words studied today' })).toBeOnTheScreen();
    expect(screen.getByTestId('today-left')).toHaveTextContent('Done for today');
  });
});

describe('the last answer shows in the Library', () => {
  const badgeOf = (term: string) => {
    const row = screen.getAllByTestId('card-row').find((r) => within(r).queryByText(term))!;
    return within(row).queryByTestId('last-grade');
  };

  test('each card shows its last answer; a card never studied shows none', async () => {
    const a = createCard(db, { term: '改札' }, T0);
    const b = createCard(db, { term: '駅' }, T0);
    createCard(db, { term: '傘' }, T0);
    gradeCard(db, a.id, 'easy');
    gradeCard(db, b.id, 'again');
    await openToday('/inbox');
    expect(badgeOf('改札')).toHaveTextContent('Easy');
    expect(badgeOf('駅')).toHaveTextContent('Again');
    expect(badgeOf('傘')).toBeNull();
  });

  test('it changes as soon as the card is answered again', async () => {
    const card = createCard(db, { term: '改札' }, T0);
    gradeCard(db, card.id, 'easy');
    await openToday('/inbox');
    gradeCard(db, card.id, 'hard');
    await databaseChanged('review_logs');
    expect(badgeOf('改札')).toHaveTextContent('Hard');
  });

  test('folder lists show it too, and VoiceOver reads it as the last answer', async () => {
    const station = createFolder(db, '駅');
    const card = createCard(db, { term: '改札', folderId: station.id }, T0);
    gradeCard(db, card.id, 'good');
    await openToday(`/folder/${station.id}`);
    expect(badgeOf('改札')).toHaveProp('accessibilityLabel', 'Last answer: Good');
  });

  test('the card screen says the last answer', async () => {
    const card = addKaisatsu();
    gradeCard(db, card.id, 'hard');
    await openToday(`/card/${card.id}`);
    expect(screen.getByTestId('card-progress')).toHaveTextContent(
      'Tried 1 time · Last answer: Hard',
    );
  });
});
