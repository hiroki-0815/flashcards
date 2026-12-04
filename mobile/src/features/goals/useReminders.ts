// Hooks for study reminders (Phase 7B P8).
import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState } from 'react-native';

import { db } from '@/db/client';
import { useLiveRead } from '@/db/useLiveRead';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import { lastSessionEnd } from '@/features/study/studySessionService';
import { now } from '@/lib/clock';
import {
  getNotificationPermission,
  requestNotificationPermission,
  type NotificationPermission,
} from '@/lib/notifications';

import { getGoal } from './goalService';
import { sendTestReminder, syncReminders } from './reminderService';

/**
 * Keeps the scheduled reminders in step: when the app opens or comes back, when it goes to
 * the background, when a study session ends (a finished day drops today's reminders), and
 * when the goal or the app's language changes.
 */
export function useReminderSync() {
  const language = useLearningLanguage();
  const { t, i18n } = useTranslation();
  const goal = useLiveRead(
    () => JSON.stringify(getGoal(db, language)),
    ['study_plans', 'study_plan_targets'],
    language,
  );
  // study_sessions is written on every answer; only its last end time triggers a sync.
  const sessionEnd = useLiveRead(
    () => lastSessionEnd(db, language)?.getTime() ?? 0,
    ['study_sessions'],
    language,
  );
  const sync = useEffectEvent(() => {
    syncReminders(db, language, t, now()).catch(() => {
      // Reminders are a convenience: a failure must never disturb studying.
    });
  });

  useEffect(() => {
    sync();
  }, [goal, sessionEnd, language, i18n.language]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', () => sync());
    return () => subscription.remove();
  }, []);
}

/** Whether notifications are allowed, and a way to ask (only when the learner turns reminders on). */
export function useNotificationPermission() {
  const [permission, setPermission] = useState<NotificationPermission | null>(null);
  useEffect(() => {
    let live = true;
    getNotificationPermission()
      .then((p) => live && setPermission(p))
      .catch(() => live && setPermission('denied'));
    return () => {
      live = false;
    };
  }, []);
  const ask = useCallback(async () => {
    const result = await requestNotificationPermission().catch(() => 'denied' as const);
    setPermission(result);
    return result;
  }, []);
  return { permission, ask };
}

/** Development only: sends a real reminder in 10 seconds; false if notifications are not allowed. */
export function useTestReminder() {
  const language = useLearningLanguage();
  const { t } = useTranslation();
  return useCallback(async () => {
    if ((await requestNotificationPermission()) !== 'granted') return false;
    await sendTestReminder(db, language, t, now());
    return true;
  }, [language, t]);
}
