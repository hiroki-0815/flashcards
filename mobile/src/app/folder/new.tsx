import { useTranslation } from 'react-i18next';

import { showToast } from '@/lib/toast';
import { FolderNameScreen } from '@/features/library/components/FolderNameScreen';
import { useFolderActions } from '@/features/library/useFolders';

export default function NewFolderScreen() {
  const { t } = useTranslation();
  const { create } = useFolderActions();
  return (
    <FolderNameScreen
      title={t('folders.newTitle')}
      submitLabel={t('folders.create')}
      onSubmit={(name) => {
        const folder = create(name);
        showToast(t('folders.created', { name: folder.name }));
      }}
      fallback="/library"
    />
  );
}
