import { Stack, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, Text } from 'react-native';

import { PlaceholderScreen } from '@/components/ui/PlaceholderScreen';

export default function NewCardScreen() {
  const { t } = useTranslation();
  return (
    <>
      <Stack.Screen
        options={{
          title: t('cardForm.newTitle'),
          headerLeft: () => (
            <Pressable onPress={() => router.back()} hitSlop={12}>
              <Text className="text-base text-ink">{t('common.close')}</Text>
            </Pressable>
          ),
        }}
      />
      <PlaceholderScreen message={t('cardForm.comingSoon')} />
    </>
  );
}
