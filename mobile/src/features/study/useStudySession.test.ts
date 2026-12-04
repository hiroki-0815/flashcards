import { act, renderHook } from '@testing-library/react-native';

import { useStudySession } from './useStudySession';

/** The card and grade of each answer (the queue step is checked in its own test). */
const calls = (fn: jest.Mock) => fn.mock.calls.map(([card, grade]) => [card, grade]);

const cards = ['改札', '駅', 'ホーム'];

test('a quick double tap answers the card only once (two taps before a re-render)', async () => {
  const onAnswer = jest.fn();
  const { result } = await renderHook(() => useStudySession(cards, onAnswer));
  await act(() => {
    result.current.answer('good');
    result.current.answer('good');
  });
  expect(calls(onAnswer)).toEqual([['改札', 'good']]);
  expect(result.current.card).toBe('駅');
});

test('each card is answered once, in order, then the session is finished', async () => {
  const onAnswer = jest.fn();
  const { result } = await renderHook(() => useStudySession(cards, onAnswer));
  for (const grade of ['hard', 'good', 'easy'] as const) {
    await act(() => result.current.answer(grade));
  }
  expect(calls(onAnswer)).toEqual([
    ['改札', 'hard'],
    ['駅', 'good'],
    ['ホーム', 'easy'],
  ]);
  expect(result.current.finished).toBe(true);
  await act(() => result.current.answer('good')); // nothing left to answer
  expect(onAnswer).toHaveBeenCalledTimes(3);
});

test('the next card always starts on its front', async () => {
  const { result } = await renderHook(() => useStudySession(cards, () => {}));
  await act(() => result.current.flip());
  expect(result.current.flipped).toBe(true);
  await act(() => result.current.answer('good'));
  expect(result.current.flipped).toBe(false);
});

test('a card answered "Again" comes back at the end, until it is remembered', async () => {
  const onAnswer = jest.fn();
  const { result } = await renderHook(() => useStudySession(['改札', '駅'], onAnswer));
  for (const grade of ['again', 'good', 'again', 'good'] as const) {
    await act(() => result.current.answer(grade));
  }
  expect(calls(onAnswer)).toEqual([
    ['改札', 'again'],
    ['駅', 'good'],
    ['改札', 'again'],
    ['改札', 'good'],
  ]);
  expect(result.current.finished).toBe(true);
  expect(result.current.answeredCount).toBe(2);
});

test('each answer reports where the queue stands next, including a card added back', async () => {
  const onAnswer = jest.fn();
  const { result } = await renderHook(() => useStudySession(['改札', '駅'], onAnswer));
  await act(() => result.current.answer('again'));
  expect(onAnswer.mock.calls[0][2]).toEqual({ queue: ['改札', '駅', '改札'], index: 1 });
  await act(() => result.current.answer('good'));
  expect(onAnswer.mock.calls[1][2]).toEqual({ queue: ['改札', '駅', '改札'], index: 2 });
});

test('a resumed session starts at its saved position', async () => {
  const { result } = await renderHook(() => useStudySession(['改札', '駅', 'ホーム'], () => {}, 2));
  expect(result.current.card).toBe('ホーム');
  expect(result.current.position).toBe(3);
  expect(result.current.answeredCount).toBe(2);
});
