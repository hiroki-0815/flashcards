import '@/global.css';
import '@/lib/i18n';

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { DatabaseGate } from '@/db/DatabaseGate';

export default function RootLayout() {
  return (
    <DatabaseGate>
      <Stack screenOptions={{ headerShown: false }} />
      <StatusBar style="auto" />
    </DatabaseGate>
  );
}
