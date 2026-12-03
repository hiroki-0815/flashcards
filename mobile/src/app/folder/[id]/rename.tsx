import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { PlaceholderScreen } from '@/components/ui/PlaceholderScreen';
import { FolderNameScreen } from '@/features/folders/components/FolderNameScreen';
import { useFolder, useFolderActions } from '@/features/folders/useFolders';

export default function RenameFolderScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const folder = useFolder(id);
  const [initialName] = useState(folder?.name);
  const { rename } = useFolderActions();

  if (!folder || initialName === undefined) {
    return <PlaceholderScreen message={t('errors.folder/not-found')} />;
  }
  return (
    <FolderNameScreen
      title={t('folders.renameTitle')}
      submitLabel={t('common.save')}
      initialName={initialName}
      onSubmit={(name) => rename(id, name)}
      fallback={{ pathname: '/folder/[id]', params: { id } }}
    />
  );
}
