import { TOAST_DURATION_MS, getToastMessage, showToast, subscribeToast } from './toast';

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
});

test('a toast is visible right away and disappears on its own', () => {
  showToast('Saved');
  expect(getToastMessage()).toBe('Saved');
  jest.advanceTimersByTime(TOAST_DURATION_MS);
  expect(getToastMessage()).toBeNull();
});

test('a new toast replaces the current one and gets its full display time', () => {
  showToast('Saved 駅');
  jest.advanceTimersByTime(TOAST_DURATION_MS - 100);
  showToast('Saved 改札');
  jest.advanceTimersByTime(200); // the first toast's timer would have fired here
  expect(getToastMessage()).toBe('Saved 改札');
  jest.advanceTimersByTime(TOAST_DURATION_MS);
  expect(getToastMessage()).toBeNull();
});

test('subscribers are told when a toast appears and disappears, until they unsubscribe', () => {
  const listener = jest.fn();
  const unsubscribe = subscribeToast(listener);
  showToast('Saved');
  jest.advanceTimersByTime(TOAST_DURATION_MS);
  expect(listener).toHaveBeenCalledTimes(2);
  unsubscribe();
  showToast('Again');
  expect(listener).toHaveBeenCalledTimes(2);
});
