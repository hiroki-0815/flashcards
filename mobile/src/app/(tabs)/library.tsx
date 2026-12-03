import { useTranslation } from 'react-i18next';

import { PlaceholderScreen } from '@/components/ui/PlaceholderScreen';
import { useInboxCount } from '@/features/flashcards/useInboxCount';

export default function LibraryScreen() {
  const { t } = useTranslation();
  const inboxCount = useInboxCount();
  return <PlaceholderScreen message={t('library.inboxCount', { count: inboxCount })} />;
}
