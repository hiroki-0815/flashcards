import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DevDatabasePanel } from '@/db/DevDatabasePanel';

export default function HomeScreen() {
  const { t } = useTranslation();

  return (
    <SafeAreaView className="flex-1 bg-white">
      <View className="flex-1 items-center justify-center px-6">
        <Text className="text-4xl font-bold text-slate-900">{t('home.greeting')}</Text>
        <Text className="mt-2 text-center text-lg text-slate-500">{t('home.tagline')}</Text>
        <DevDatabasePanel />
      </View>
    </SafeAreaView>
  );
}
