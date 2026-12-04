// Local notifications (expo-notifications; works in Expo Go): the app's only contact with the
// phone's notification system. No push, no server: everything is scheduled on the device.
import * as Notifications from 'expo-notifications';
import { IosAuthorizationStatus } from 'expo-notifications';

export type NotificationPermission = 'granted' | 'denied' | 'undetermined';

/** A notification to show at a time; `url` is the screen a tap opens. */
export type ScheduledNotice = { id: string; at: Date; title: string; body: string; url: string };

/** While the app is open, a reminder still shows its banner (without a sound). */
export function configureNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

const toPermission = (status: Notifications.NotificationPermissionsStatus): NotificationPermission => {
  // iOS: its own status is the reliable one (provisional counts as allowed).
  const ios = status.ios?.status;
  if (
    status.granted ||
    ios === IosAuthorizationStatus.AUTHORIZED ||
    ios === IosAuthorizationStatus.PROVISIONAL ||
    ios === IosAuthorizationStatus.EPHEMERAL
  ) {
    return 'granted';
  }
  if (ios === IosAuthorizationStatus.NOT_DETERMINED || status.status === 'undetermined') {
    return 'undetermined';
  }
  return 'denied';
};

export async function getNotificationPermission(): Promise<NotificationPermission> {
  return toPermission(await Notifications.getPermissionsAsync());
}

/** Asks the learner (only the first time; afterwards iOS answers from Settings). */
export async function requestNotificationPermission(): Promise<NotificationPermission> {
  return toPermission(await Notifications.requestPermissionsAsync());
}

/**
 * Replaces every scheduled notification whose id starts with `prefix` by `notices`. Other
 * notifications are left alone.
 */
export async function replaceScheduled(prefix: string, notices: readonly ScheduledNotice[]) {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((request) => request.identifier.startsWith(prefix))
      .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier)),
  );
  for (const notice of notices) {
    await Notifications.scheduleNotificationAsync({
      identifier: notice.id,
      content: { title: notice.title, body: notice.body, data: { url: notice.url } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: notice.at },
    });
  }
}

/**
 * Calls `open(url)` when the learner taps one of our notifications, including the tap that
 * launched the app. Returns a function to stop listening.
 */
export function onNotificationTap(open: (url: string) => void): () => void {
  const handle = (response: Notifications.NotificationResponse | null) => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const url = response.notification.request.content.data?.url;
    if (typeof url === 'string' && url.startsWith('/')) open(url);
  };
  void Notifications.getLastNotificationResponseAsync().then((response) => {
    handle(response);
    if (response) void Notifications.clearLastNotificationResponseAsync();
  });
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
}
