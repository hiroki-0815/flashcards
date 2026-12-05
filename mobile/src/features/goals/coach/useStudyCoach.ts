// Study Coach (C3): runs the conversation (coachState.ts) against the real planning engine, and
// saves the plan only when the learner confirms it.
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { db } from '@/db/client';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import { now } from '@/lib/clock';
import { isAppError, type AppErrorCode } from '@/lib/errors';

import { useGoalActions } from '../useGoals';
import { useNotificationPermission } from '../useReminders';
import { createCoachEngine } from './coachEngine';
import { draftScopes } from './coachPlaces';
import { coachStep, initialCoachState, type CoachEvent } from './coachState';

export function useStudyCoach() {
  const language = useLearningLanguage();
  const { t } = useTranslation();
  const { save } = useGoalActions();
  const notifications = useNotificationPermission();
  // One engine per conversation: the library as it was when the coach opened.
  const engine = useMemo(
    () =>
      createCoachEngine(db, language, now(), {
        allCards: t('goals.allCards'),
        inbox: t('library.inboxTitle'),
        separator: t('coach.listSeparator'),
      }),
    [language, t],
  );
  const [state, setState] = useState(() =>
    coachStep(initialCoachState(), { type: 'start' }, engine.factsOf),
  );
  const [saveError, setSaveError] = useState<AppErrorCode | null>(null);

  const send = useCallback(
    (event: CoachEvent) => setState((current) => coachStep(current, event, engine.factsOf)),
    [engine],
  );

  /** Reminder times need notifications: asked when the learner picks a time, not before. */
  const chooseTimes = useCallback(
    async (times: string[]) => {
      if (times.length > 0 && notifications.permission !== 'granted') {
        if ((await notifications.ask()) !== 'granted') return false;
      }
      send({ type: 'answer', change: { reminderTimes: times }, text: null });
      return true;
    },
    [notifications, send],
  );

  /** Saves the plan (the only save), then the coach leads to the first session. */
  const confirm = useCallback(() => {
    const { answers } = state;
    if (!answers.placeIds || !answers.deadline) return;
    try {
      save({
        scopes: draftScopes(answers.placeIds),
        deadline: answers.deadline,
        minutesPerDay: answers.minutes ?? null,
        reminderTimes: answers.reminderTimes ?? [],
        finalCheck: answers.finalCheck,
      });
      setSaveError(null);
      send({ type: 'confirmed' });
    } catch (e) {
      if (!isAppError(e)) throw e;
      setSaveError(e.code);
    }
  }, [state, save, send]);

  return {
    state,
    engine,
    plan: engine.planOf(state.answers),
    send,
    chooseTimes,
    confirm,
    saveError,
    notificationsDenied: notifications.permission === 'denied',
  };
}
