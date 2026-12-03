import '@/global.css';
import '@/lib/i18n';

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { ToastHost } from '@/components/ui/ToastHost';
import { DatabaseGate } from '@/db/DatabaseGate';

export default function RootLayout() {
  return (
    <DatabaseGate>
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="card/new" options={{ presentation: 'modal' }} />
      </Stack>
      <ToastHost />
      <StatusBar style="auto" />
    </DatabaseGate>
  );
}
