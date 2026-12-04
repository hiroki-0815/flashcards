// Phase 7B P8: reading the notification permission on the (fake) phone. Requirement: iOS's
// own status decides; provisional and ephemeral delivery count as allowed.
import { fakeNotifications } from './testNotifications';
import { getNotificationPermission, requestNotificationPermission } from './notifications';

beforeEach(() => fakeNotifications.reset());

test.each([
  [0, 'undetermined'],
  [1, 'denied'],
  [2, 'granted'],
  [3, 'granted'],
  [4, 'granted'],
])('iOS status %i reads as %s', async (status, expected) => {
  fakeNotifications.status = status;
  expect(await getNotificationPermission()).toBe(expected);
});

test('asking returns the learner\'s answer; iOS asks only once', async () => {
  fakeNotifications.answerWhenAsked = 1;
  expect(await requestNotificationPermission()).toBe('denied');
  fakeNotifications.answerWhenAsked = 2;
  expect(await requestNotificationPermission()).toBe('denied');
});
