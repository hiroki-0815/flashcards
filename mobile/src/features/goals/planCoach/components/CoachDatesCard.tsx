import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { useFormatDay } from '../../components/useFormatDay';
import type { PeriodRange } from '../../components/useFormatPeriod';
import type { DatesCard } from '../messageParts';
import { parsePeriod } from '../planText';

/**
 * A plan's dates in a coach message (P5): 90%, 95% and every word, as rows rather than
 * sentences, for the daily time the message is about; marked when they are provisional.
 */
export function CoachDatesCard({
  card,
  formatPeriod,
}: {
  card: DatesCard;
  formatPeriod: (range: PeriodRange) => string;
}) {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  // The card hugs its content (self-start): a label with flex-1 has no width of its own, so a
  // long value ("2027年5月〜6月ごろ") squeezed it to a letter (iPhone, 2026-12-11). The label keeps
  // its width; a value too long for the card wraps instead.
  const row = (testID: string, label: string, value: string, strong = false) => (
    <View testID={testID} className="flex-row justify-between gap-3">
      <Text className={`shrink-0 text-base text-ink ${strong ? 'font-semibold' : ''}`}>
        {label}
      </Text>
      <Text className={`shrink text-right text-base text-ink ${strong ? 'font-semibold' : ''}`}>
        {value}
      </Text>
    </View>
  );
  return (
    <View
      testID="coach-dates"
      className="max-w-[90%] gap-1 self-start rounded-2xl border border-line bg-surface px-4 py-3"
    >
      <View className="flex-row items-center justify-between gap-3">
        {card.minutes !== null ? (
          <Text className="text-sm font-semibold text-inkMuted">
            {t('planCoach.datesAt', { minutes: card.minutes })}
          </Text>
        ) : (
          <View />
        )}
        {card.provisional ? (
          <Text testID="coach-dates-provisional" className="text-xs text-inkMuted">
            {t('planCoach.datesProvisional')}
          </Text>
        ) : null}
      </View>
      {card.d90
        ? row(
            'coach-dates-90',
            t('planCoach.card90'),
            t('planCoach.cardAround', { date: formatDay(card.d90) }),
          )
        : null}
      {card.d95
        ? row(
            'coach-dates-95',
            t('planCoach.card95'),
            // 95% by month (see PERIOD_PARAMS).
            t('planCoach.cardAround', { date: formatPeriod(parsePeriod(card.d95)) }),
          )
        : null}
      {card.all === 'none' || card.all === 'unsure'
        ? row(
            'coach-dates-all',
            t('planCoach.cardAll'),
            t(card.all === 'none' ? 'planCoach.datesAllNone' : 'planCoach.datesAllUnsure'),
            true,
          )
        : card.all
          ? row(
              'coach-dates-all',
              t('planCoach.cardAll'),
              t('planCoach.cardPeriod', { period: formatPeriod(parsePeriod(card.all)) }),
              true,
            )
          : null}
    </View>
  );
}
