import { act, renderHook } from '@testing-library/react-native';

import { useStudySession } from './useStudySession';

const cards = ['改札', '駅', 'ホーム'];

test('a quick double tap answers the card only once (two taps before a re-render)', async () => {
  const onAnswer = jest.fn();
  const { result } = await renderHook(() => useStudySession(cards, onAnswer));
  await act(() => {
    result.current.answer('good');
    result.current.answer('good');
  });
  expect(onAnswer.mock.calls).toEqual([['改札', 'good']]);
  expect(result.current.card).toBe('駅');
});

test('each card is answered once, in order, then the session is finished', async () => {
  const onAnswer = jest.fn();
  const { result } = await renderHook(() => useStudySession(cards, onAnswer));
  for (const grade of ['hard', 'good', 'easy'] as const) {
    await act(() => result.current.answer(grade));
  }
  expect(onAnswer.mock.calls).toEqual([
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
  expect(onAnswer.mock.calls).toEqual([
    ['改札', 'again'],
    ['駅', 'good'],
    ['改札', 'again'],
    ['改札', 'good'],
  ]);
  expect(result.current.finished).toBe(true);
  expect(result.current.cardCount).toBe(2);
});
