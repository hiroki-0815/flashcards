import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { PlaceholderScreen } from '@/components/ui/PlaceholderScreen';
import { AddCardHeaderButton } from '@/features/cards/components/AddCardButton';
import { CardList } from '@/features/cards/components/CardList';
import { goBackOr } from '@/lib/navigation';
import colors from '@/theme/colors';

import { canHoldSubfolders } from '../folderService';
import { findNode, pathTo } from '../folderTree';
import { useFolderMenu } from '../useFolderMenu';
import { useFolder, useFolderActions, useFolderTree } from '../useFolders';
import { Breadcrumbs } from './Breadcrumbs';
import { DraggableFolderRow } from './DraggableFolderRow';

type Props = { id: string };

/**
 * A folder: where it is (when nested), its subfolders, then its own cards. Its name is the
 * title; the "…" menu has New folder inside / Rename / Delete. Study covers the subfolders too.
 */
export function FolderScreen({ id }: Props) {
  const { t } = useTranslation();
  const folder = useFolder(id);
  const tree = useFolderTree();
  const openMenu = useFolderMenu(useCallback(() => goBackOr('/library'), []));
  const menuForSubfolder = useFolderMenu();
  const { moveTo } = useFolderActions();
  const node = findNode(tree, id);
  const path = pathTo(tree, id);
  const subfolders = node?.children ?? [];
  const canAddSubfolder = canHoldSubfolders(node?.depth ?? 0);

  if (!folder) return <PlaceholderScreen message={t('errors.folder/not-found')} />;

  return (
    <>
      <Stack.Screen
        options={{
          title: folder.name,
          headerRight: () => (
            <View className="flex-row items-center gap-4">
              <AddCardHeaderButton folderId={id} />
              <Pressable
                onPress={() => openMenu({ ...folder, canAddSubfolder })}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel={t('folders.moreActions')}
              >
                <Ionicons name="ellipsis-horizontal-circle-outline" size={26} color={colors.ink} />
              </Pressable>
            </View>
          ),
        }}
      />
      <CardList
        folderId={id}
        studyCount={node?.cardCount}
        header={
          path.length > 1 || subfolders.length > 0 ? (
            <View>
              {path.length > 1 ? <Breadcrumbs path={path} /> : null}
              {subfolders.length > 0 ? (
                <Text
                  accessibilityRole="header"
                  className="px-5 pb-1 pt-3 text-sm font-semibold uppercase text-inkMuted"
                >
                  {t('library.subfolders')}
                </Text>
              ) : null}
            </View>
          ) : null
        }
        leading={subfolders.map((sub) => ({
          key: sub.id,
          render: (index: number) => (
            <DraggableFolderRow
              folder={sub}
              index={index}
              count={subfolders.length}
              onMove={moveTo}
              onOpenMenu={() =>
                menuForSubfolder({ ...sub, canAddSubfolder: canHoldSubfolders(sub.depth) })
              }
            />
          ),
        }))}
        onMoveLeading={(from, to) => {
          const sub = subfolders[from];
          if (sub) moveTo(sub.id, to);
        }}
        afterLeading={
          // Visible (not only in the menu) so it is easy to find; hidden at the deepest level.
          <View className={canAddSubfolder ? 'border-b border-line' : ''}>
            {canAddSubfolder ? (
              <Pressable
                testID="new-subfolder"
                onPress={() => router.push({ pathname: '/folder/new', params: { parentId: id } })}
                accessibilityRole="button"
                accessibilityLabel={t('folders.newSubfolderTitle', { parent: folder.name })}
                className="flex-row items-center gap-3 px-5 py-3 active:bg-field"
              >
                <Ionicons name="add-circle-outline" size={22} color={colors.inkMuted} />
                <Text className="text-base text-inkMuted">{t('library.newFolder')}</Text>
              </Pressable>
            ) : null}
          </View>
        }
      />
    </>
  );
}
