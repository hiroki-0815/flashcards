// An in-memory stand-in for the phone's notification system (expo-notifications can't run in
// Node): permission, the list of scheduled notifications, and taps. Tests check what ends up
// scheduled, as they would on a phone. Installed for every test in jest.setup.ts.
type Request = {
  identifier: string;
  content: { title?: string; body?: string; data?: Record<string, unknown> };
  trigger: { type: string; date: Date | number };
};
type Response = { actionIdentifier: string; notification: { date: number; request: Request } };

const DEFAULT_ACTION_IDENTIFIER = 'expo.modules.notifications.actions.DEFAULT';
const IosAuthorizationStatus = {
  NOT_DETERMINED: 0,
  DENIED: 1,
  AUTHORIZED: 2,
  PROVISIONAL: 3,
  EPHEMERAL: 4,
} as const;

export const fakeNotifications = {
  /** What iOS answers: 0 not asked, 1 denied, 2 allowed. */
  status: 0 as number,
  /** What the learner answers when asked. */
  answerWhenAsked: 2 as number,
  timesAsked: 0,
  scheduled: new Map<string, Request>(),
  lastResponse: null as Response | null,
  listeners: new Set<(r: Response) => void>(),
  reset() {
    this.status = 0;
    this.answerWhenAsked = 2;
    this.timesAsked = 0;
    this.scheduled.clear();
    this.lastResponse = null;
    this.listeners.clear();
  },
  /** The learner taps a notification while the app runs. */
  tap(identifier: string, url: string, actionIdentifier = DEFAULT_ACTION_IDENTIFIER) {
    const response: Response = {
      actionIdentifier,
      notification: {
        date: Date.now(),
        request: { identifier, content: { data: { url } }, trigger: { type: 'date', date: 0 } },
      },
    };
    for (const listener of this.listeners) listener(response);
  },
};

const permissions = () => {
  const status = fakeNotifications.status;
  return {
    granted: status === IosAuthorizationStatus.AUTHORIZED,
    status: status === 0 ? 'undetermined' : status === 2 ? 'granted' : 'denied',
    canAskAgain: status === 0,
    expires: 'never',
    ios: { status },
  };
};

export const expoNotificationsMock = {
  DEFAULT_ACTION_IDENTIFIER,
  IosAuthorizationStatus,
  SchedulableTriggerInputTypes: { DATE: 'date' },
  setNotificationHandler: () => {},
  getPermissionsAsync: async () => permissions(),
  requestPermissionsAsync: async () => {
    fakeNotifications.timesAsked++;
    // iOS asks only once; afterwards it answers from Settings.
    if (fakeNotifications.status === 0) fakeNotifications.status = fakeNotifications.answerWhenAsked;
    return permissions();
  },
  getAllScheduledNotificationsAsync: async () => [...fakeNotifications.scheduled.values()],
  cancelScheduledNotificationAsync: async (identifier: string) => {
    fakeNotifications.scheduled.delete(identifier);
  },
  scheduleNotificationAsync: async (request: Request & { identifier?: string }) => {
    const identifier = request.identifier ?? `n${fakeNotifications.scheduled.size}`;
    fakeNotifications.scheduled.set(identifier, { ...request, identifier });
    return identifier;
  },
  getLastNotificationResponseAsync: async () => fakeNotifications.lastResponse,
  clearLastNotificationResponseAsync: async () => {
    fakeNotifications.lastResponse = null;
  },
  addNotificationResponseReceivedListener: (listener: (r: Response) => void) => {
    fakeNotifications.listeners.add(listener);
    return { remove: () => fakeNotifications.listeners.delete(listener) };
  },
};
