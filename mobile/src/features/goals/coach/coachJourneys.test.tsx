// Study Coach C11 step 5: whole conversations, end to end, on the real screens (router,
// database, planning engine; the AI server and notifications are fakes). Requirements
// (approved): the coach always returns to the right planning step; questions, what-ifs,
// recommendations, corrections, going back and failures never change or lose answers; a
// what-if changes the draft only with "Change it"; nothing is saved before "Start this plan",
// and then exactly what was shown is saved. English, Japanese and mixed conversations.
import { FunctionsHttpError } from '@supabase/supabase-js';
import { act, fireEvent } from '@testing-library/react-native';
import { Stack } from 'expo-router';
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
import { gradeCard } from '@/features/study/reviewService';
import { insertNewReviewState } from '@/features/study/reviewStateRepository';
import { i18n } from '@/lib/i18n';
import { normalizeTerm } from '@/lib/text';
import { fakeNotifications } from '@/lib/testNotifications';

import { addDays, toDayKey } from '../goalPlan';
import { getGoal } from '../goalService';
import { planOwnPace } from '../journeyService';
import { previewGoal } from '../workloadService';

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
  // The AI is never needed unless a test says so: a call fails the test.
  mockServer.answer = async () => {
    throw new Error('unexpected AI call');
  };
  station = createFolder(db, '駅', T0).id;
  food = createFolder(db, '食べ物', T0).id;
  addCards(30, station, '駅');
  addCards(40, food, '食');
  addCards(2, null, '受');
});
afterEach(() => i18n.changeLanguage('en'));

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
const press = async (testID: string) => {
  await fireEvent.press(screen.getByTestId(testID));
  await act(async () => {});
};
const type = async (text: string) => {
  await fireEvent.changeText(screen.getByTestId('coach-input'), text);
  await fireEvent.press(screen.getByRole('button', { name: /^(Send|送信)$/ }));
  await act(async () => {});
};
const coachSaid = (text: string | RegExp) =>
  expect(screen.getAllByText(text).length).toBeGreaterThan(0);
/** The step the coach is on: the options shown belong to it. */
const atStep = (step: string) => expect(screen.getByTestId(`coach-step-${step}`)).toBeOnTheScreen();
const nothingSaved = () => expect(getGoal(db, 'ja')).toBeNull();
/** What the AI server answers next (the real v5 shape). */
const ai = (data: Record<string, unknown>) => {
  mockServer.answer = async () => ({ data, error: null });
};
const offline = () => {
  mockServer.answer = async () => {
    throw new TypeError('Network request failed');
  };
};
const planRow = (row: 'minutes' | 'deadline') => screen.getByTestId(`plan-${row}`);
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
const startOn = async (place: RegExp, button: string) => {
  await openCoach();
  atStep('question-places');
  await tap(place, 'checkbox');
  await tap(button);
};

test('1. a normal plan: each step in order, saved only with "Start this plan", as shown', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  atStep('question-deadline');
  await tap('2 weeks');
  atStep('question-minutes');
  await tap('15 min');
  atStep('question-reminders');
  await tap('No reminders');
  atStep('plan');
  expect(planRow('deadline')).toHaveTextContent('By Fri, Dec 18 · 14 days');
  expect(planRow('minutes')).toHaveTextContent('Up to 15 min a day');
  nothingSaved();
  await press('coach-confirm');
  expect(getGoal(db, 'ja')).toMatchObject({
    scopes: [{ kind: 'folder', folderId: station }],
    deadline: addDays(today, 13),
    minutesPerDay: 15,
    reminderTimes: [],
    milestoneOn: null,
  });
  atStep('start');
  expect(mockServer.calls).toHaveLength(0);
});

// Changed (C12/v5, 2026-12-07): not knowing the time either now gets starter plans at my own
// pace (the engine's, one recommended) instead of "I need a deadline or a daily time". The
// learner can still decline them and pick a time, then get a recommended deadline.
test('2. not knowing: the time first, then starter plans; declined, a recommended deadline', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  await type("I'm not sure");
  atStep('question-minutes');
  await type('おまかせ'); // no deadline yet: starter plans at my own pace
  coachSaid(/^No problem\. Here are a few easy ways to start at your own pace/);
  atStep('offer');
  expect(
    screen.getByRole('button', { name: /^At my own pace, 10 min a day · Recommended/ }),
  ).toBeTruthy();
  nothingSaved();
  await press('offer-none');
  atStep('question-minutes');
  await tap('10 min');
  atStep('question-deadline');
  const fit = [7, 14, 30].find(
    (d) => preview([station], addDays(today, d - 1), 10).feasibility.fits,
  )!;
  const recommended = screen.getByRole('button', { name: / · Recommended$/ });
  nothingSaved();
  await fireEvent.press(recommended);
  await act(async () => {});
  atStep('question-reminders');
  await type('What do you recommend?');
  atStep('question-reminders');
  await tap('No reminders');
  atStep('plan');
  await type('What do you recommend?');
  coachSaid("This plan fits your time. I'd start it as it is.");
  nothingSaved();
  await press('coach-confirm');
  expect(getGoal(db, 'ja')).toMatchObject({ deadline: addDays(today, fit - 1), minutesPerDay: 10 });
  expect(mockServer.calls).toHaveLength(0);
});

test('3. questions on learning science and FSRS: answered, then the same step; answers kept', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  await tap('2 weeks');
  for (const question of [
    'How does spaced repetition work?',
    'What happens if I forget a word?',
    'What does memory established mean?',
    'Why are reviews scheduled like that?',
  ]) {
    await type(question);
    atStep('question-minutes');
  }
  coachSaid(/^I schedule reviews with FSRS, a spaced-repetition method/);
  coachSaid(/^Forgetting is part of learning\./);
  coachSaid(
    /^A word's memory counts as established when .* at least 21 days, .* at least 85%\. Right now, 0 of your 72 words are established\./,
  );
  // Asked again after each answer; the deadline chosen is still there.
  expect(screen.getAllByText('How much time can you study a day?').length).toBeGreaterThanOrEqual(
    5,
  );
  await tap('15 min');
  await tap('No reminders');
  expect(planRow('deadline')).toHaveTextContent('By Fri, Dec 18 · 14 days');
  nothingSaved();
});

test('4. several questions at different steps: each answered with the numbers of that moment', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  await type('When will I finish?'); // nothing to work it out from yet
  coachSaid("Tell me your deadline or your daily time, and I'll work it out.");
  atStep('question-deadline');
  await tap('2 weeks');
  await type('How many reviews a day?');
  const p = preview([station], addDays(today, 13), null);
  coachSaid(
    `On this plan: about ${p.dailyNew} new words a day, and the busiest day needs about ${p.busiestMinutes} min with reviews.`,
  );
  atStep('question-minutes');
  await tap('15 min');
  await type('Can I change the goal later?');
  atStep('question-reminders');
  await tap('No reminders');
  await type('What if I miss a day?');
  await type('いつ終わる？');
  coachSaid(/^If you keep to the plan, you'll have started every word by Fri, Dec 18\./);
  atStep('plan');
  nothingSaved();
});

test('5. what-ifs never change the draft; a question during one keeps the choice open', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  await tap('2 weeks');
  await tap('15 min');
  await tap('No reminders');
  await type('Is 5 minutes enough?');
  atStep('whatIf');
  await type('What is FSRS?');
  atStep('whatIf'); // still open
  await tap('Keep as is');
  atStep('plan');
  await type('12/31だったら？');
  coachSaid(/^By Thu, Dec 31: about \d+ new words a day/);
  await tap('Keep as is');
  await type('Is 15 minutes enough?'); // what they have: no choice to make
  coachSaid("That's what you have now.");
  atStep('plan');
  expect(planRow('deadline')).toHaveTextContent('By Fri, Dec 18 · 14 days');
  expect(planRow('minutes')).toHaveTextContent('Up to 15 min a day');
  nothingSaved();
  expect(mockServer.calls).toHaveLength(0);
});

test('6. accepting a what-if: changed with the tap, then saved as changed', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  await tap('2 weeks');
  await tap('15 min');
  await tap('No reminders');
  ai({
    version: 5,
    action: { type: 'whatIf', change: { deadline: '2026-12-11' }, clarify: false },
  });
  await type('What if I finish by next Friday instead?');
  atStep('whatIf');
  // The plan as it is stays on screen to compare with, but can't be started meanwhile.
  expect(planRow('deadline')).toHaveTextContent('By Fri, Dec 18 · 14 days');
  expect(screen.queryByTestId('coach-confirm')).toBeNull();
  await tap('Change it');
  atStep('plan');
  expect(planRow('deadline')).toHaveTextContent('By Fri, Dec 11 · 7 days');
  nothingSaved();
  await press('coach-confirm');
  expect(getGoal(db, 'ja')).toMatchObject({ deadline: '2026-12-11', minutesPerDay: 15 });
});

test('7. corrections, typed or tapped: only what changed; back to the step it was on', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  await tap('2 weeks');
  await tap('15 min');
  atStep('question-reminders');
  ai({ version: 5, action: { type: 'answer', change: { minutes: 30 } } });
  await type('やっぱり30分にして');
  atStep('question-reminders'); // the open question again
  await tap('No reminders');
  expect(planRow('minutes')).toHaveTextContent('Up to 30 min a day');
  await press('plan-deadline');
  atStep('question-deadline');
  await tap('1 month');
  atStep('plan');
  expect(planRow('deadline')).toHaveTextContent('By Sun, Jan 3 · 30 days');
  expect(planRow('minutes')).toHaveTextContent('Up to 30 min a day');
  // Typed with the plan on screen: the AI reads it; only the minutes change.
  ai({ version: 5, action: { type: 'answer', change: { minutes: 45 } } });
  await type('make it 45 minutes');
  atStep('plan');
  expect(planRow('minutes')).toHaveTextContent('Up to 45 min a day');
  expect(planRow('deadline')).toHaveTextContent('By Sun, Jan 3 · 30 days');
  expect(mockServer.calls).toHaveLength(2);
  nothingSaved();
});

test('8. ambiguous: checked first; "Keep as is" returns to the step; "Change it" applies', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  await tap('2 weeks');
  ai({ version: 5, action: { type: 'whatIf', change: { minutes: 20 }, clarify: true } });
  await type('hmm, 20 maybe');
  coachSaid("Just to check, here's what that would mean.");
  const asked = screen.getAllByText('How much time can you study a day?').length;
  await tap('Keep as is');
  atStep('question-minutes');
  // Back to the question, asked again.
  expect(screen.getAllByText('How much time can you study a day?')).toHaveLength(asked + 1);
  await type('20分ぐらいかな');
  await tap('Change it');
  atStep('question-reminders');
  await tap('No reminders');
  expect(planRow('minutes')).toHaveTextContent('Up to 20 min a day');
  nothingSaved();
});

test('9. in Japanese, with English and Japanese mixed, start to finish', async () => {
  await i18n.changeLanguage('ja');
  await openCoach();
  await tap(/^駅 · 30$/, 'checkbox');
  await tap('このフォルダにする');
  await type('わからない');
  atStep('question-minutes');
  await type('FSRSって何？');
  atStep('question-minutes');
  await tap('15分');
  atStep('question-deadline');
  await type('Is 12/20 OK?');
  coachSaid('この内容に変更しますか？');
  await tap('変更する');
  atStep('question-reminders');
  await type('戻って');
  atStep('question-minutes');
  await type('15 min');
  atStep('question-reminders');
  await tap('リマインダーなし');
  atStep('plan');
  nothingSaved();
  await press('coach-confirm');
  expect(getGoal(db, 'ja')).toMatchObject({ deadline: '2026-12-20', minutesPerDay: 15 });
  expect(mockServer.calls).toHaveLength(0);
});

test('10. offline and AI trouble: said, the text kept, taps and local questions keep working', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  await tap('2 weeks');
  offline();
  await type('about a quarter of an hour');
  coachSaid(/^I can't read typed answers while you're offline\./);
  expect(screen.getByTestId('coach-input')).toHaveDisplayValue('about a quarter of an hour');
  atStep('question-minutes');
  await type('What if I miss a day?'); // read on the phone
  coachSaid(/^Missing a day is fine: nothing is lost\./);
  mockServer.answer = async () => ({
    data: null,
    error: new FunctionsHttpError(
      new Response(JSON.stringify({ error: { code: 'ai/unavailable' } }), { status: 503 }),
    ),
  });
  await type('about a quarter of an hour');
  coachSaid("I can't read typed answers right now. Try again later, or tap an option.");
  // Changed (v5, 2026-12-07): a reply of the wrong shape is AI trouble (the text can be sent
  // again), not "not understood". Nothing changes either way.
  ai({ nonsense: true });
  await type('about a quarter of an hour');
  expect(
    screen.getAllByText("I can't read typed answers right now. Try again later, or tap an option."),
  ).toHaveLength(2);
  expect(screen.getByTestId('coach-input')).toHaveDisplayValue('about a quarter of an hour');
  atStep('question-minutes');
  await tap('15 min');
  await tap('No reminders');
  nothingSaved();
  await press('coach-confirm'); // saving needs no connection
  expect(getGoal(db, 'ja')).toMatchObject({ minutesPerDay: 15 });
});

test('11. a large goal that does not fit: said honestly, what-ifs at the choice, a journey saved', async () => {
  addCards(300, food, '多');
  await startOn(/^All cards · 372$/, 'Use all cards');
  await tap('1 week');
  await tap('5 min');
  atStep('fix');
  await type('When will I finish?');
  coachSaid("At 5 min a day this plan doesn't fit your time, so Fri, Dec 11 isn't realistic yet.");
  atStep('fix');
  await type('Is 60 minutes enough?');
  atStep('whatIf');
  await tap('Keep as is');
  atStep('fix');
  nothingSaved();
  await press('fix-journey');
  atStep('question-reminders');
  await tap('No reminders');
  atStep('plan');
  nothingSaved();
  await press('coach-confirm');
  expect(getGoal(db, 'ja')).toMatchObject({ milestoneOn: '2026-12-11', minutesPerDay: 5 });
});

// Changed (C12, 2026-12-07): when no date fits, "At my own pace" is recommended (marked), not
// nothing: the same time a day, new words as it allows. Still no deadline is invented.
test('11b. reviews alone fill the time: no deadline is invented; own pace is recommended', async () => {
  const busy = createFolder(db, '忙', T0).id;
  for (let i = 0; i < 60; i++) {
    const card = createCard(db, { term: `忙${i}`, folderId: busy }, T0);
    gradeCard(db, card.id, 'again', T0);
  }
  await startOn(/^食べ物 · 40$/, 'Use this folder');
  await type('わからない');
  await type('1分');
  coachSaid(
    /^At 1 min a day, no date within a year fits all these words\. I'd learn at your own pace/,
  );
  // Only own pace is marked: no day.
  expect(screen.getAllByRole('button', { name: / · Recommended$/ })).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'At my own pace · Recommended' })).toBeTruthy();
  atStep('question-deadline');
  nothingSaved();
});

test('12. back and start over: back keeps answers; "Keep going" resumes; "Start over" clears', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  await tap('2 weeks');
  await tap('15 min');
  await type('go back');
  atStep('question-minutes');
  await tap('15 min');
  atStep('question-reminders');
  await type('start over');
  atStep('restart');
  await press('restart-no');
  coachSaid("Okay, let's pick up where we left off.");
  atStep('question-reminders');
  await tap('No reminders');
  atStep('plan');
  await type('最初からやり直したい');
  await press('restart-yes');
  atStep('question-places');
  expect(screen.queryByTestId('coach-plan')).toBeNull();
  nothingSaved();
  // A new plan from the start works as usual.
  await tap(/^食べ物 · 40$/, 'checkbox');
  await tap('Use this folder');
  atStep('question-deadline');
});

// C12: "At my own pace" from the deadline question, and from a goal that does not fit, on the
// real engine: the estimate shown is the one saved; nothing is saved before "Start this plan".
test('13. at my own pace: a daily time is needed; the estimate shown is the one saved', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  await tap('At my own pace');
  coachSaid(/^At your own pace, then: no deadline\./);
  atStep('question-minutes');
  expect(screen.queryByRole('button', { name: 'No limit' })).toBeNull();
  await tap('10 min');
  const own = planOwnPace(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station }], minutesPerDay: 10 },
    T0,
  )!;
  expect(own.finishOn).not.toBeNull();
  atStep('question-reminders');
  await tap('No reminders');
  atStep('plan');
  expect(screen.getByTestId('plan-own-pace')).toHaveTextContent('At your own pace (no deadline)');
  expect(screen.getByTestId('plan-own-pace-finish')).toHaveTextContent(
    /^Every word first studied by about /,
  );
  expect(screen.queryByTestId('plan-deadline')).toBeNull();
  expect(screen.queryByRole('switch')).toBeNull(); // no final check without a last day
  nothingSaved();
  await press('coach-confirm');
  expect(getGoal(db, 'ja')).toMatchObject({
    scopes: [{ kind: 'folder', folderId: station }],
    adaptive: true,
    milestoneOn: null,
    deadline: null,
    estimatedFinish: own.finishOn,
    minutesPerDay: 10,
    finalCheck: false,
    words: null,
  });
  expect(mockServer.calls).toHaveLength(0);
});

test('14. a goal that does not fit: "At my own pace" keeps the time and every word', async () => {
  addCards(300, food, '多');
  await startOn(/^All cards · 372$/, 'Use all cards');
  await tap('1 week');
  await tap('5 min');
  atStep('fix');
  await press('fix-own-pace');
  atStep('question-reminders');
  await tap('No reminders');
  atStep('plan');
  nothingSaved();
  await press('coach-confirm');
  expect(getGoal(db, 'ja')).toMatchObject({
    scopes: [{ kind: 'library' }],
    adaptive: true,
    milestoneOn: null,
    minutesPerDay: 5,
    words: null,
  });
});

test('15. typed in Japanese: 自分のペースで, then a time; "制限なし" is not taken at its own pace', async () => {
  await i18n.changeLanguage('ja');
  try {
    await startOn(/^駅 · 30$/, 'このフォルダにする');
    await type('自分のペースで');
    atStep('question-minutes');
    await type('制限なし');
    coachSaid(/^自分のペースで学習するには、1日の時間が必要です/);
    atStep('question-minutes');
    await type('15分');
    atStep('question-reminders');
    nothingSaved();
    expect(mockServer.calls).toHaveLength(0);
  } finally {
    await i18n.changeLanguage('en');
  }
});

// ---- v5: the AI leads the conversation within the engine's numbers ------------------------

const fmtDay = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
/** The v5 turn the AI server answers next. */
const turnReply = (action: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  ai({ version: 5, action, reply: null, remember: [], usage: null, ...extra });
const ownPaceAt = (minutes: number) =>
  planOwnPace(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station }], minutesPerDay: minutes },
    T0,
  )!;

test('16. the iPhone conversation: "I don’t know", then "それもわからない": starter plans, one recommended', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  await type('I don’t know'); // the iOS keyboard's apostrophe: read on the phone
  atStep('question-minutes');
  expect(mockServer.calls).toHaveLength(0);
  turnReply(
    { type: 'offer', options: ['own-10', 'own-15'], recommended: 'own-10', complete: false },
    {
      reply:
        "Let's start small at your own pace: you'd first study every word by about {{own-10.finish}}.",
      remember: ['unsureDeadline', 'unsureTime'],
    },
  );
  await type('それもわからない');
  // The AI's words, with the engine's date filled in; its plans as buttons with their numbers.
  const at10 = ownPaceAt(10);
  coachSaid(
    `Let's start small at your own pace: you'd first study every word by about ${fmtDay(at10.finishOn!)}.`,
  );
  atStep('offer');
  expect(screen.getByTestId('offer-own-10')).toHaveTextContent(
    /At my own pace, 10 min a day · Recommended/,
  );
  expect(screen.getByTestId('offer-own-15')).toBeTruthy();
  expect(screen.queryByTestId('offer-own-20')).toBeNull(); // only what the AI picked
  // The context the AI got: the draft, the engine's plans and the conversation so far.
  const body = mockServer.calls[0].body as Record<string, unknown>;
  expect(body).toMatchObject({ version: 5, step: 'minutes', text: 'それもわからない' });
  expect((body.options as { id: string }[]).map((o) => o.id)).toEqual([
    'own-10',
    'own-15',
    'own-20',
  ]);
  expect((body.history as { from: string; text: string }[]).at(-1)).toMatchObject({
    from: 'coach',
  });
  expect((body.history as { text: string }[]).some((h) => h.text === 'I don’t know')).toBe(true);
  nothingSaved();
  await press('offer-own-10');
  atStep('question-reminders');
  await tap('No reminders');
  atStep('plan');
  expect(screen.getByTestId('plan-own-pace')).toBeTruthy();
  nothingSaved();
  await press('coach-confirm');
  expect(getGoal(db, 'ja')).toMatchObject({
    adaptive: true,
    milestoneOn: null,
    minutesPerDay: 10,
    estimatedFinish: at10.finishOn,
  });
});

test('17. "全部おまかせ": a complete plan in one step, still confirmed twice before saving', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  turnReply(
    { type: 'offer', options: ['own-15'], recommended: 'own-15', complete: true },
    { reply: 'I picked a steady pace for you. You can add reminders later.' },
  );
  await type('全部おまかせ');
  atStep('offer');
  nothingSaved();
  await press('offer-own-15');
  // Nothing else asked: reminders left off (changeable on the plan).
  atStep('plan');
  expect(screen.getByTestId('plan-reminders')).toHaveTextContent('No reminders');
  nothingSaved();
  await press('coach-confirm');
  expect(getGoal(db, 'ja')).toMatchObject({ adaptive: true, minutesPerDay: 15, reminderTimes: [] });
});

test('18. what the AI gets: never folder names, card words or ids, nor text that named a folder', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  await tap('2 weeks');
  await type('食べ物も入れて'); // names a folder: pointed to tapping, never sent
  // A what-if read on the phone that names a folder: answered here, and kept out of the AI's history.
  await type('食べ物だけなら15分で足りる？');
  atStep('whatIf');
  await tap('Keep as is');
  expect(mockServer.calls).toHaveLength(0);
  turnReply({ type: 'clarify' }, { reply: 'Do you mean on weekdays only?' });
  await type('it depends on the day');
  expect(mockServer.calls).toHaveLength(1);
  const sent = JSON.stringify(mockServer.calls[0].body);
  expect(sent).not.toMatch(/駅|食べ物|食\d|受\d/);
  expect(sent).not.toContain(station);
  expect(sent).not.toContain(food);
  // The conversation is there, with the chosen folders hidden.
  expect(sent).toContain('[chosen folders]');
  coachSaid('Do you mean on weekdays only?');
  atStep('question-minutes'); // a clarifying question changes nothing
});

test('19. invalid AI answers change nothing and save nothing', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  await tap('2 weeks');
  // Plans the app never sent: the app's own recommendation instead.
  turnReply({ type: 'offer', options: ['own-999'], recommended: 'own-999' });
  await type('you choose');
  expect(screen.queryByTestId('offer-own-999')).toBeNull();
  // A value out of range: not applied.
  turnReply({ type: 'answer', change: { minutes: 999, deadline: '2030-01-01' } });
  await type('lots of time');
  coachSaid(/^Sorry, I didn't quite get that\./);
  // A reply naming a fact that was not sent: its words are not shown; the action still checked.
  turnReply({ type: 'topic', topic: 'workload' }, { reply: 'About {{made.up}} a day.' });
  await type('how heavy is it');
  expect(screen.queryByText(/About .* a day\./)).toBeNull();
  nothingSaved();
});

test('20. preferences said earlier go to the AI with every later message', async () => {
  await startOn(/^駅 · 30$/, 'Use this folder');
  turnReply(
    { type: 'clarify' },
    { reply: 'Got it. What matters most to you?', remember: ['prefersShortSessions'] },
  );
  await type('I only have short breaks');
  turnReply({ type: 'clarify' }, { reply: 'Okay.' });
  await type('mostly on the train');
  expect(mockServer.calls[1].body.preferences).toEqual(['prefersShortSessions']);
});
