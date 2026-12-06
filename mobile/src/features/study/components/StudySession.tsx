import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useFinalCheckResult } from '@/features/goals/useGoals';
import { answerFeedback, flipFeedback, sessionEndFeedback } from '@/lib/haptics';
import { goBackOr } from '@/lib/navigation';

import { formatClock, secondsLeft } from '../sessionTimer';
import { openExtraPractice, studyAgain } from '../studyLinks';
import type { StudyScope } from '../studyQueueService';
import { useGradeCard } from '../useGrading';
import { kindOf } from '../studySessionService';
import { useSessionClock, useSessionRun, useSessionStore } from '../useSessionRun';
import { useStudySession, type QueueStep } from '../useStudySession';
import { AnswerButtons } from './AnswerButtons';
import { FlipCard } from './FlipCard';

/** A big full-width button for the thumb zone at the bottom of the screen. */
function BottomButton({
  label,
  onPress,
  secondary = false,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      className={`items-center rounded-2xl py-5 active:opacity-80 ${
        secondary ? 'border border-line bg-surface' : 'bg-ink'
      }`}
    >
      <Text className={`text-lg font-semibold ${secondary ? 'text-ink' : 'text-surface'}`}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The end of a session, or a session with nothing to study. */
function EndScreen({
  title,
  message,
  action,
  onClose,
}: {
  title: string;
  message?: string;
  /** A main button above Close, e.g. "Keep going". */
  action?: { label: string; onPress: () => void };
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <View className="flex-1 justify-center gap-6 p-6">
      <View className="items-center gap-2">
        <Text accessibilityRole="header" className="text-center text-3xl font-bold text-ink">
          {title}
        </Text>
        {message ? <Text className="text-center text-lg text-inkMuted">{message}</Text> : null}
      </View>
      <View className="gap-3">
        {action ? <BottomButton label={action.label} onPress={action.onPress} /> : null}
        <BottomButton label={t('common.close')} onPress={onClose} secondary={!!action} />
      </View>
    </View>
  );
}

/**
 * Full-screen study: one card at a time, built for one hand on a moving train. Where it is
 * gets saved after every answer, so an interruption can be resumed from Today.
 */
export function StudySession({
  scope,
  resumeId,
  checkPlanId,
  extra = false,
}: {
  scope: StudyScope;
  resumeId?: string;
  /** A goal's id: run its final check (every goal card once). */
  checkPlanId?: string;
  /** Extra practice after today's list. */
  extra?: boolean;
}) {
  const { t } = useTranslation();
  const run = useSessionRun(scope, resumeId, checkPlanId, extra);
  const kind = kindOf(run.session);
  const isCheck = run.session.purpose === 'final-check';
  const checkResult = useFinalCheckResult(isCheck ? run.session.planId : null);
  const gradeCard = useGradeCard();
  const store = useSessionStore();
  const [limitSec, setLimitSec] = useState(run.session.timeLimitSec);
  const [timeUp, setTimeUp] = useState(false);
  // No more cards, or time is up: the clock stops.
  const [stopped, setStopped] = useState(run.session.position >= run.cards.length);
  const elapsed = useSessionClock(run.session.elapsedMs, !stopped, (ms) =>
    store.saveTime(run.session.id, ms),
  );

  const saveStep = (step: QueueStep<{ id: string }>, elapsedMs: number, ended: boolean) =>
    store.save(
      {
        ...run.session,
        timeLimitSec: limitSec,
        cardIds: step.queue.map((card) => card.id),
        position: step.index,
        elapsedMs,
      },
      ended,
    );

  const session = useStudySession(
    run.cards,
    (card, grade, next) => {
      gradeCard(card.id, grade, run.session.id);
      answerFeedback();
      const elapsedMs = elapsed();
      const finished = next.index >= next.queue.length;
      // The card on screen is always finished; time's up shows after its answer.
      const over = !finished && limitSec !== null && elapsedMs >= limitSec * 1000;
      saveStep(next, elapsedMs, finished || over);
      if (over) setTimeUp(true);
      if (finished || over) {
        setStopped(true);
        sessionEndFeedback();
      }
    },
    run.session.position,
    isCheck,
  );
  const ended = session.finished || timeUp;
  const flip = () => {
    flipFeedback();
    session.flip();
  };
  const left = secondsLeft(limitSec, elapsed());

  const close = () => {
    store.end(run.session.id);
    goBackOr('/');
  };
  const keepGoing = () => {
    setLimitSec(null);
    setTimeUp(false);
    setStopped(false);
    store.save(
      {
        ...run.session,
        timeLimitSec: null,
        cardIds: session.queue.map((card) => card.id),
        position: session.index,
        elapsedMs: elapsed(),
      },
      false,
    );
  };
  const insets = useSafeAreaInsets();

  const end = () => {
    if (timeUp) {
      return {
        title: t('study.timeUpTitle'),
        message: t('study.doneMessage', { count: session.answeredCount }),
        action: { label: t('study.keepGoing'), onPress: keepGoing },
      };
    }
    if (isCheck && session.total > 0) {
      return {
        title: t('study.finalCheckDone'),
        message: checkResult
          ? t('study.finalCheckResult', {
              recalled: checkResult.recalled,
              count: checkResult.total,
            })
          : undefined,
      };
    }
    if (kind === 'today') {
      // Today's list is done (or was already): extra practice is there if wanted.
      return {
        title: t('study.todayDoneTitle'),
        message:
          session.total > 0
            ? t('study.doneMessage', { count: session.answeredCount })
            : t('study.nothingLeftToday'),
        action: { label: t('study.extraPractice'), onPress: () => openExtraPractice() },
      };
    }
    if (kind === 'extra') {
      return session.total > 0
        ? {
            title: t('study.doneTitle'),
            message: t('study.doneMessage', { count: session.answeredCount }),
            action: { label: t('study.practiceMore'), onPress: () => openExtraPractice() },
          }
        : { title: t('study.noExtraTitle'), message: t('study.noExtraMessage') };
    }
    if (session.total > 0) {
      return {
        title: t('study.doneTitle'),
        message: t('study.doneMessage', { count: session.answeredCount }),
        // Another round right away, in a fresh order.
        action: { label: t('study.studyAgain'), onPress: () => studyAgain(run.session.scope) },
      };
    }
    return { title: t('study.emptyTitle') };
  };

  return (
    // Its own top bar instead of the iOS header (see-through, it blurred content under it).
    // Insets as padding: the device's notch and home bar sizes are runtime values Tailwind
    // classes can't express (SafeAreaView left the bar under the status bar here).
    <View
      className="flex-1 bg-field"
      style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
    >
      <View className="h-12 flex-row items-center px-4">
        <View className="flex-1 items-start">
          {/* On the finish screen the big Close button at the bottom is enough. */}
          {ended ? null : (
            <Pressable onPress={close} hitSlop={12} accessibilityRole="button">
              <Text className="text-lg text-ink">{t('common.close')}</Text>
            </Pressable>
          )}
        </View>
        {ended ? null : (
          <Text accessibilityRole="header" className="text-base font-semibold text-inkMuted">
            {t('study.progress', session)}
          </Text>
        )}
        <View className="flex-1 items-end">
          {ended || left === null ? null : (
            <Text
              testID="time-left"
              accessibilityLabel={t('study.timeLeftA11y', { time: formatClock(left) })}
              className={`text-base font-semibold ${left === 0 ? 'text-danger' : 'text-inkMuted'}`}
            >
              {formatClock(left)}
            </Text>
          )}
        </View>
      </View>
      {session.card && !timeUp ? (
        <View className="flex-1 gap-4 p-4">
          <FlipCard card={session.card} flipped={session.flipped} onFlip={flip} />
          {session.flipped ? (
            <AnswerButtons onAnswer={session.answer} />
          ) : (
            <BottomButton label={t('study.showAnswer')} onPress={flip} />
          )}
        </View>
      ) : (
        <EndScreen {...end()} onClose={close} />
      )}
    </View>
  );
}
