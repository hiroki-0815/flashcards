import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';

import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import { TextField } from '@/components/ui/TextField';
import { isAppError, type AppErrorCode } from '@/lib/errors';
import colors from '@/theme/colors';

import { flattenTree, type FolderNode } from '../folderTree';
import { useFolderActions, useFolderTree } from '../useFolders';

type Props = {
  /** The current choice; null = Inbox. */
  selectedId: string | null;
  onSelect: (folderId: string | null) => void;
};

type RowProps = {
  icon: 'file-tray-outline' | 'folder-outline';
  name: string;
  selected: boolean;
  onPress: () => void;
  /** 0 = top level; deeper folders are indented under their parent. */
  depth?: number;
};

// Full class names so Tailwind keeps them; deeper levels share the last indent.
const INDENT = ['pl-5', 'pl-11', 'pl-[68px]', 'pl-[92px]', 'pl-[116px]'];

function ChoiceRow({ icon, name, selected, onPress, depth = 0 }: RowProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={name}
      className={`flex-row items-center gap-3 py-3.5 pr-5 active:bg-field ${INDENT[Math.min(depth, INDENT.length - 1)]}`}
    >
      <Ionicons name={icon} size={22} color={colors.inkMuted} />
      <Text className="flex-1 text-lg text-ink" numberOfLines={1}>
        {name}
      </Text>
      {selected ? <Ionicons name="checkmark" size={22} color={colors.ink} /> : null}
    </Pressable>
  );
}

/** "＋ New folder" that turns into a name field; creating selects the new folder. */
function NewFolderRow({ onCreated }: { onCreated: (folderId: string) => void }) {
  const { t } = useTranslation();
  const language = useLearningLanguage();
  const { create } = useFolderActions();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<AppErrorCode | 'unexpected' | null>(null);
  const canCreate = name.trim() !== '';

  const submit = () => {
    if (!canCreate) return;
    try {
      onCreated(create(name).id);
    } catch (e) {
      if (isAppError(e)) setError(e.code);
      else {
        console.error('Creating the folder failed', e);
        setError('unexpected');
      }
    }
  };

  if (!editing) {
    return (
      <Pressable
        onPress={() => setEditing(true)}
        accessibilityRole="button"
        accessibilityLabel={t('library.newFolder')}
        className="flex-row items-center gap-3 px-5 py-3.5 active:bg-field"
      >
        <Ionicons name="add-circle" size={22} color={colors.ink} />
        <Text className="text-lg font-medium text-ink">{t('library.newFolder')}</Text>
      </Pressable>
    );
  }

  return (
    <View className="gap-2 px-5 py-3">
      <View className="flex-row items-center gap-3">
        <View className="flex-1">
          <TextField
            placeholder={t(`folders.namePlaceholder.${language}`)}
            accessibilityLabel={t('folders.nameLabel')}
            value={name}
            onChangeText={(value) => {
              setName(value);
              setError(null);
            }}
            autoFocus
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={submit}
          />
        </View>
        <Pressable
          onPress={submit}
          disabled={!canCreate}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canCreate }}
          hitSlop={8}
        >
          <Text className={`text-base font-semibold ${canCreate ? 'text-ink' : 'text-subtle'}`}>
            {t('folders.create')}
          </Text>
        </Pressable>
      </View>
      {error ? (
        <Text accessibilityRole="alert" className="text-base text-danger">
          {error === 'unexpected' ? t('common.unexpectedError') : t(`errors.${error}`)}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * List for choosing a place for cards: the Inbox or a folder, or a new folder made on the
 * spot. Shown by the /folder/pick screen (adding a card; moving cards in Task 3.3).
 */
export function FolderPicker({ selectedId, onSelect }: Props) {
  const { t } = useTranslation();
  // Every folder, each followed by its subfolders (indented).
  const folders = flattenTree(useFolderTree());

  return (
    // See CardFormFields: KeyboardAvoidingView instead of automaticallyAdjustKeyboardInsets.
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      className="flex-1"
    >
      <FlatList<FolderNode>
        className="flex-1 bg-surface"
        // The iOS header is translucent; let it push the list below it.
        contentInsetAdjustmentBehavior="automatic"
        data={folders}
        keyExtractor={(folder) => folder.id}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <ChoiceRow
            icon="file-tray-outline"
            name={t('library.inboxTitle')}
            selected={selectedId === null}
            onPress={() => onSelect(null)}
          />
        }
        renderItem={({ item }) => (
          <ChoiceRow
            icon="folder-outline"
            name={item.name}
            selected={item.id === selectedId}
            onPress={() => onSelect(item.id)}
            depth={item.depth}
          />
        )}
        ItemSeparatorComponent={() => <View className="ml-14 h-px bg-line" />}
        ListFooterComponent={
          <View>
            <View className="ml-14 h-px bg-line" />
            <NewFolderRow onCreated={onSelect} />
          </View>
        }
      />
    </KeyboardAvoidingView>
  );
}
