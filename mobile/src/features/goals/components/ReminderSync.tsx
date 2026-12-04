import { router } from 'expo-router';
import { useEffect } from 'react';

import { onNotificationTap } from '@/lib/notifications';

import { useReminderSync } from '../useReminders';

/** Keeps study reminders scheduled, and opens study when one is tapped. Renders nothing. */
export function ReminderSync() {
  useReminderSync();
  useEffect(() => onNotificationTap((url) => router.push(url as never)), []);
  return null;
}
