import { router } from 'expo-router';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text } from 'react-native';

import type { FolderNode } from '../folderTree';

/**
 * Where a nested folder is: "Library › 駅 › 乗り換え". Each part above the current folder goes
 * straight back to it.
 */
export function Breadcrumbs({ path }: { path: FolderNode[] }) {
  const { t } = useTranslation();
  const current = path[path.length - 1];
  const above = path.slice(0, -1);
  const separator = <Text className="text-sm text-subtle">›</Text>;

  return (
    <ScrollView
      testID="breadcrumbs"
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={t('folders.path')}
      contentContainerClassName="items-center gap-1.5 px-5 py-2"
    >
      <Pressable onPress={() => router.dismissTo('/library')} accessibilityRole="link" hitSlop={8}>
        <Text className="text-sm text-inkMuted">{t('tabs.library')}</Text>
      </Pressable>
      {above.map((folder) => (
        <Fragment key={folder.id}>
          {separator}
          <Pressable
            onPress={() =>
              router.dismissTo({ pathname: '/folder/[id]', params: { id: folder.id } })
            }
            accessibilityRole="link"
            hitSlop={8}
          >
            <Text className="text-sm text-inkMuted">{folder.name}</Text>
          </Pressable>
        </Fragment>
      ))}
      {separator}
      <Text className="text-sm font-semibold text-ink">{current.name}</Text>
    </ScrollView>
  );
}
