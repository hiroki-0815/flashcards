import { useTranslation } from 'react-i18next';

import { PlaceholderScreen } from '@/components/ui/PlaceholderScreen';

export default function SettingsScreen() {
  const { t } = useTranslation();
  return <PlaceholderScreen message={t('settings.comingSoon')} />;
}
