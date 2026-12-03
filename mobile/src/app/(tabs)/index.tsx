import { useTranslation } from 'react-i18next';
import { Text } from 'react-native';

import { PlaceholderScreen } from '@/components/ui/PlaceholderScreen';

export default function TodayScreen() {
  const { t } = useTranslation();
  return (
    <PlaceholderScreen message={t('today.comingSoon')}>
      <Text className="mt-4 text-center text-sm text-subtle">{t('today.tagline')}</Text>
    </PlaceholderScreen>
  );
}
