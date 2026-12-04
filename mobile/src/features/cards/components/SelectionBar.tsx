import Ionicons from '@expo/vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import colors from '@/theme/colors';

type Props = { count: number; onMove: () => void; onDelete: () => void };

/** Bottom bar while choosing cards: Move and Delete, disabled until a card is chosen. */
export function SelectionBar({ count, onMove, onDelete }: Props) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const enabled = count > 0;

  return (
    <View
      testID="selection-bar"
      className="flex-row border-t border-line bg-surface px-5 pt-3"
      // The home-bar inset is a runtime value Tailwind classes can't express.
      style={{ paddingBottom: Math.max(insets.bottom, 12) }}
    >
      <Pressable
        onPress={onMove}
        disabled={!enabled}
        accessibilityRole="button"
        accessibilityLabel={t('library.moveCards')}
        accessibilityState={{ disabled: !enabled }}
        className="flex-1 flex-row items-center justify-center gap-2 py-2 active:opacity-60"
      >
        <Ionicons
          name="folder-open-outline"
          size={22}
          color={enabled ? colors.ink : colors.subtle}
        />
        <Text className={`text-base font-semibold ${enabled ? 'text-ink' : 'text-subtle'}`}>
          {t('library.moveCards')}
        </Text>
      </Pressable>
      <Pressable
        onPress={onDelete}
        disabled={!enabled}
        accessibilityRole="button"
        accessibilityLabel={t('library.deleteCards')}
        accessibilityState={{ disabled: !enabled }}
        className="flex-1 flex-row items-center justify-center gap-2 py-2 active:opacity-60"
      >
        <Ionicons name="trash-outline" size={22} color={enabled ? colors.danger : colors.subtle} />
        <Text className={`text-base font-semibold ${enabled ? 'text-danger' : 'text-subtle'}`}>
          {t('library.deleteCards')}
        </Text>
      </Pressable>
    </View>
  );
}
