import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { goBackOr } from '@/lib/navigation';

import { switchToPractice } from '../studyLinks';
import {
  useScopeCardCount,
  useSessionCards,
  type StudyMode,
  type StudyScope,
} from '../useStudyCards';
import { useGradeCard } from '../useGrading';
import { useStudySession } from '../useStudySession';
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
  onPractice,
  onClose,
}: {
  title: string;
  message?: string;
  onPractice?: () => void;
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
        {onPractice ? <BottomButton label={t('study.practiceAll')} onPress={onPractice} /> : null}
        <BottomButton label={t('common.close')} onPress={onClose} secondary={!!onPractice} />
      </View>
    </View>
  );
}

/** Full-screen study: one card at a time, built for one hand on a moving train. */
export function StudySession({ scope, mode }: { scope: StudyScope; mode: StudyMode }) {
  const { t } = useTranslation();
  const cards = useSessionCards(scope, mode);
  const scopeCardCount = useScopeCardCount(scope);
  const gradeCard = useGradeCard();
  const session = useStudySession(cards, (card, grade) => gradeCard(card.id, grade));
  const close = () => goBackOr('/');
  const insets = useSafeAreaInsets();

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
          {session.finished ? null : (
            <Pressable onPress={close} hitSlop={12} accessibilityRole="button">
              <Text className="text-lg text-ink">{t('common.close')}</Text>
            </Pressable>
          )}
        </View>
        {session.finished ? null : (
          <Text accessibilityRole="header" className="text-base font-semibold text-inkMuted">
            {t('study.progress', session)}
          </Text>
        )}
        <View className="flex-1" />
      </View>
      {session.card ? (
        <View className="flex-1 gap-4 p-4">
          <FlipCard card={session.card} flipped={session.flipped} onFlip={session.flip} />
          {session.flipped ? (
            <AnswerButtons onAnswer={session.answer} />
          ) : (
            <BottomButton label={t('study.showAnswer')} onPress={session.flip} />
          )}
        </View>
      ) : (
        <EndScreen
          {...(session.cardCount > 0
            ? {
                title: t('study.doneTitle'),
                message: t('study.doneMessage', { count: session.cardCount }),
                // Another round right away (from today's cards; a practice round is the last).
                onPractice: mode === 'due' ? () => switchToPractice(scope) : undefined,
              }
            : scopeCardCount > 0
              ? // Cards exist, none due today: offer extra practice.
                {
                  title: t('study.allDoneTitle'),
                  message: t('study.allDoneMessage'),
                  onPractice: () => switchToPractice(scope),
                }
              : { title: t('study.emptyTitle') })}
          onClose={close}
        />
      )}
    </View>
  );
}
