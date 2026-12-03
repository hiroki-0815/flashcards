import { useTranslation } from 'react-i18next';

import { PlaceholderScreen } from '@/components/ui/PlaceholderScreen';
import { DevDatabasePanel } from '@/db/DevDatabasePanel';

export default function LibraryScreen() {
  const { t } = useTranslation();
  return (
    <PlaceholderScreen message={t('library.comingSoon')}>
      <DevDatabasePanel />
    </PlaceholderScreen>
  );
}
