import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs, router } from 'expo-router';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { NewFolderHeaderButton } from '@/features/library/components/NewFolderHeaderButton';
import colors from '@/theme/colors';

type IconName = ComponentProps<typeof Ionicons>['name'];

type TabIconProps = { outline: IconName; filled: IconName; focused: boolean; size: number };

/** iOS convention: filled icon for the selected tab, outline for the others. */
function TabIcon({ outline, filled, focused, size }: TabIconProps) {
  return (
    <Ionicons
      name={focused ? filled : outline}
      color={focused ? colors.ink : colors.subtle}
      size={size}
    />
  );
}

const tabIcon = (outline: IconName, filled: IconName) =>
  function Icon({ focused, size }: { focused: boolean; size: number }) {
    return <TabIcon outline={outline} filled={filled} focused={focused} size={size} />;
  };

/** The raised "+" in the middle of the tab bar: opens the new-card screen instead of a tab. */
function AddButtonIcon() {
  return (
    <View className="h-12 w-12 items-center justify-center rounded-full bg-ink">
      <Ionicons name="add" size={30} color={colors.surface} />
    </View>
  );
}

export default function TabsLayout() {
  const { t } = useTranslation();

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.subtle,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: t('tabs.today'), tabBarIcon: tabIcon('today-outline', 'today') }}
      />
      <Tabs.Screen
        name="library"
        options={{
          title: t('tabs.library'),
          tabBarIcon: tabIcon('library-outline', 'library'),
          headerRight: () => <NewFolderHeaderButton />,
        }}
      />
      <Tabs.Screen
        name="add"
        options={{
          title: t('tabs.add'),
          tabBarAccessibilityLabel: t('tabs.add'),
          tabBarLabel: () => null,
          tabBarIcon: () => <AddButtonIcon />,
        }}
        listeners={{
          tabPress: (event) => {
            event.preventDefault();
            router.push('/card/new');
          },
        }}
      />
      <Tabs.Screen
        name="search"
        options={{ title: t('tabs.search'), tabBarIcon: tabIcon('search-outline', 'search') }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: t('tabs.settings'), tabBarIcon: tabIcon('settings-outline', 'settings') }}
      />
    </Tabs>
  );
}
