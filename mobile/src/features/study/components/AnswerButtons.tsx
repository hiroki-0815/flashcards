import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { GRADES, type ReviewGrade } from '../scheduler';

/** Again / Hard / Good / Easy in the thumb zone. Each tap is one try at the card. */
export function AnswerButtons({ onAnswer }: { onAnswer: (grade: ReviewGrade) => void }) {
  const { t } = useTranslation();
  return (
    <View className="flex-row gap-2">
      {GRADES.map((grade) => (
        <Pressable
          key={grade}
          onPress={() => onAnswer(grade)}
          accessibilityRole="button"
          className={`flex-1 items-center rounded-2xl py-5 active:opacity-80 ${
            grade === 'good' ? 'bg-ink' : 'border border-line bg-surface'
          }`}
        >
          <Text
            className={`text-base font-semibold ${
              grade === 'good' ? 'text-surface' : grade === 'again' ? 'text-danger' : 'text-ink'
            }`}
          >
            {t(`study.grade.${grade}`)}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
