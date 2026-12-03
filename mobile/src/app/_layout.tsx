import '@/global.css';
import '@/lib/i18n';

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { ToastHost } from '@/components/ui/ToastHost';
import { DatabaseGate } from '@/db/DatabaseGate';
import { applyStoredAppLanguage } from '@/features/settings/appLanguage';

export default function RootLayout() {
  return (
    <DatabaseGate onReady={applyStoredAppLanguage}>
      {/* Back button shows only "<": a previous-screen label could be a route name like "(tabs)". */}
      <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal' }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="card/new" options={{ presentation: 'modal' }} />
        <Stack.Screen name="card/[id]/edit" options={{ presentation: 'modal' }} />
        <Stack.Screen name="folder/new" options={{ presentation: 'modal' }} />
        <Stack.Screen name="folder/[id]/rename" options={{ presentation: 'modal' }} />
        <Stack.Screen name="folder/pick" options={{ presentation: 'modal' }} />
      </Stack>
      <ToastHost />
      <StatusBar style="auto" />
    </DatabaseGate>
  );
}
