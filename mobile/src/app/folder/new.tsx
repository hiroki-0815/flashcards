import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { PlaceholderScreen } from '@/components/ui/PlaceholderScreen';
import { showToast } from '@/lib/toast';
import { FolderNameScreen } from '@/features/library/components/FolderNameScreen';
import { useFolder, useFolderActions } from '@/features/library/useFolders';

/** New folder: at the top level, or inside `parentId`. */
export default function NewFolderScreen() {
  const { t } = useTranslation();
  const { parentId } = useLocalSearchParams<{ parentId?: string }>();
  const parent = useFolder(parentId ?? '');
  const { create } = useFolderActions();

  if (parentId && !parent) return <PlaceholderScreen message={t('errors.folder/not-found')} />;
  return (
    <FolderNameScreen
      title={
        parent ? t('folders.newSubfolderTitle', { parent: parent.name }) : t('folders.newTitle')
      }
      submitLabel={t('folders.create')}
      onSubmit={(name) => {
        const folder = create(name, parent?.id ?? null);
        showToast(t('folders.created', { name: folder.name }));
      }}
      fallback={parent ? { pathname: '/folder/[id]', params: { id: parent.id } } : '/library'}
    />
  );
}
