import { useTranslation } from 'react-i18next';

import { PlaceholderScreen } from '@/components/ui/PlaceholderScreen';

export default function SearchScreen() {
  const { t } = useTranslation();
  return <PlaceholderScreen message={t('search.comingSoon')} />;
}
