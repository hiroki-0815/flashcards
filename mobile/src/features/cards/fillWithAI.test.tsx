// Task 7.2: "Fill with AI" on the real New card screen. Only the network (Supabase client) and
// the native database are replaced; the form, the fill rule and saving are real.
import { act, fireEvent, renderHook } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter, screen, testRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import NewCardScreen from '@/app/card/new';
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import '@/lib/i18n';

import { toFormValues } from './cardFormValues';
import { listCards } from './cardService';
import type { CardForm } from './useCardForm';
import { useFillWithAI } from './useFillWithAI';

const mockDb: { current?: Db } = {};
jest.mock('@/db/client', () => ({
  get db() {
    return mockDb.current;
  },
}));
jest.mock('expo-sqlite', () => jest.requireActual('@/db/testChangeListeners').expoSqliteMock);

/** The server: each test sets what `generate-card` answers. */
const mockServer: {
  answer: () => Promise<{ data: unknown; error: unknown }>;
  calls: { name: string; body: unknown }[];
} = { answer: async () => ({ data: null, error: null }), calls: [] };
jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' } } }, error: null }),
      signInAnonymously: async () => ({ data: { session: null }, error: new Error('unused') }),
    },
    functions: {
      invoke: (name: string, options?: { body?: unknown }) => {
        mockServer.calls.push({ name, body: options?.body });
        return mockServer.answer();
      },
    },
  },
}));

const kaisatsu = {
  reading: 'かいさつ',
  meaning: 'ticket gate',
  examples: [{ sentence: '改札で待つ。', translation: 'Wait at the gate.' }],
  nuance: 'At train stations.',
};

beforeEach(async () => {
  mockDb.current = (await createTestDrizzle()).db;
  mockServer.calls = [];
  mockServer.answer = async () => ({ data: kaisatsu, error: null });
});

async function openNewCard() {
  await renderRouter(
    { _layout: () => <Stack />, index: () => <Text>home</Text>, 'card/new': NewCardScreen },
    { initialUrl: '/' },
  );
  await testRouter.push('/card/new');
}

const fillButton = () => screen.getByTestId('fill-with-ai');
const field = (placeholder: string) => screen.getByPlaceholderText(placeholder);
const typeWord = (word: string) => fireEvent.changeText(field('e.g. 改札'), word);

test('the button is disabled until a word is typed, and nothing is sent', async () => {
  await openNewCard();
  expect(fillButton()).toBeDisabled();
  await typeWord('   ');
  expect(fillButton()).toBeDisabled();
});

test('filling puts the suggestion into the fields, which stay editable and save', async () => {
  await openNewCard();
  await typeWord('改札');
  await fireEvent.press(fillButton());

  expect(mockServer.calls).toEqual([
    { name: 'generate-card', body: { term: '改札', language: 'ja' } },
  ]);
  expect(field('e.g. かいさつ').props.value).toBe('かいさつ');
  expect(field('e.g. ticket gate').props.value).toBe('ticket gate');
  expect(field('How it is used, politeness, easy mix-ups').props.value).toBe('At train stations.');

  await fireEvent.changeText(field('e.g. ticket gate'), 'ticket barrier');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(listCards(mockDb.current!, null)).toEqual([
    expect.objectContaining({
      term: '改札',
      reading: 'かいさつ',
      meaning: 'ticket barrier',
      nuance: 'At train stations.',
      examples: kaisatsu.examples,
    }),
  ]);
});

test('a reading the learner typed is sent along and kept', async () => {
  await openNewCard();
  await typeWord('生');
  await fireEvent.changeText(field('e.g. かいさつ'), 'なま');
  await fireEvent.press(fillButton());
  expect(mockServer.calls[0].body).toEqual({ term: '生', language: 'ja', reading: 'なま' });
  expect(field('e.g. かいさつ').props.value).toBe('なま');
});

test('offline: a clear message, the typed word stays and the card can still be saved', async () => {
  mockServer.answer = async () => {
    throw new TypeError('Network request failed');
  };
  await openNewCard();
  await typeWord('改札');
  await fireEvent.press(fillButton());

  expect(screen.getByTestId('fill-with-ai-message')).toHaveTextContent(
    "Can't reach the server. Check your connection and try again.",
  );
  expect(field('e.g. 改札').props.value).toBe('改札');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(listCards(mockDb.current!, null)).toHaveLength(1);
});

test('a word typed while waiting is not overwritten by the late answer', async () => {
  let respond: (value: { data: unknown; error: null }) => void = () => {};
  mockServer.answer = () => new Promise((resolve) => (respond = resolve));
  await openNewCard();
  await typeWord('改札');
  await fireEvent.press(fillButton());
  expect(screen.getByText('Filling…')).toBeOnTheScreen();

  await typeWord('改札口');
  await act(async () => respond({ data: kaisatsu, error: null }));

  expect(field('e.g. 改札').props.value).toBe('改札口');
  expect(field('e.g. ticket gate').props.value).toBe('');
  expect(screen.queryByTestId('fill-with-ai-message')).toBeNull();
});

test('tapping twice while waiting sends one request', async () => {
  let respond: (value: { data: unknown; error: null }) => void = () => {};
  mockServer.answer = () => new Promise((resolve) => (respond = resolve));
  await openNewCard();
  await typeWord('改札');
  await fireEvent.press(fillButton());
  await fireEvent.press(fillButton());
  await act(async () => respond({ data: kaisatsu, error: null }));
  expect(mockServer.calls).toHaveLength(1);
});

test('when every field already has text, nothing changes and it says so', async () => {
  await openNewCard();
  await typeWord('改札');
  await fireEvent.changeText(field('e.g. かいさつ'), 'かいさつ');
  await fireEvent.changeText(field('e.g. ticket gate'), 'gate');
  await fireEvent.changeText(field('e.g. 改札で待ってて。'), '改札で。');
  await fireEvent.changeText(field('How it is used, politeness, easy mix-ups'), 'mine');
  await fireEvent.press(fillButton());
  expect(field('e.g. ticket gate').props.value).toBe('gate');
  expect(screen.getByTestId('fill-with-ai-message')).toHaveTextContent(
    'All fields already have text: nothing was changed.',
  );
});

test('text typed in other fields while waiting is kept; only empty fields are filled', async () => {
  let respond: (value: { data: unknown; error: null }) => void = () => {};
  mockServer.answer = () => new Promise((resolve) => (respond = resolve));
  await openNewCard();
  await typeWord('改札');
  await fireEvent.press(fillButton());
  await fireEvent.changeText(field('e.g. ticket gate'), 'my meaning');
  await act(async () => respond({ data: kaisatsu, error: null }));

  expect(field('e.g. ticket gate').props.value).toBe('my meaning');
  expect(field('How it is used, politeness, easy mix-ups').props.value).toBe('At train stations.');
});

test('two taps arriving before the screen updates send one request', async () => {
  const form = {
    values: { ...toFormValues(), term: '改札' },
    fillFrom: () => 'filled',
  } as unknown as CardForm;
  const { result } = await renderHook(() => useFillWithAI(form, 'ja'));
  await act(async () => {
    await Promise.all([result.current.fill(), result.current.fill()]);
  });
  expect(mockServer.calls).toHaveLength(1);
});

test('after filling a kanji word, the romaji of the new reading appear', async () => {
  await openNewCard();
  await typeWord('改札');
  await fireEvent.press(fillButton());
  expect(screen.getAllByTestId('romaji')[0]).toHaveTextContent('kaisatsu');
});

test('examples with a kana reading show romaji; it is saved, and goes away when the sentence is edited', async () => {
  mockServer.answer = async () => ({
    data: {
      ...kaisatsu,
      examples: [{ sentence: '改札で待つ。', reading: 'かいさつでまつ。', translation: 'Wait.' }],
    },
    error: null,
  });
  await openNewCard();
  await typeWord('改札');
  await fireEvent.press(fillButton());
  const guides = () => screen.getAllByTestId('romaji').map((g) => g.props.children);
  expect(guides()).toEqual(['kaisatsu', 'Kaisatsudematsu.']);

  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(listCards(mockDb.current!, null)[0].examples).toEqual([
    { sentence: '改札で待つ。', reading: 'かいさつでまつ。', translation: 'Wait.' },
  ]);
});

test('editing a suggested sentence removes its romaji (it would be out of date)', async () => {
  mockServer.answer = async () => ({
    data: {
      ...kaisatsu,
      examples: [{ sentence: '改札で待つ。', reading: 'かいさつでまつ。', translation: 'Wait.' }],
    },
    error: null,
  });
  await openNewCard();
  await typeWord('改札');
  await fireEvent.press(fillButton());
  await fireEvent.changeText(screen.getByDisplayValue('改札で待つ。'), '改札で会う。');
  expect(screen.getAllByTestId('romaji')).toHaveLength(1);
});
