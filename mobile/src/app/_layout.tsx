import '@/global.css';
import '@/lib/i18n';

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { ToastHost } from '@/components/ui/ToastHost';
import { DatabaseGate } from '@/db/DatabaseGate';
import { prepareSettings } from '@/features/settings/startup';
import { useSettings } from '@/features/settings/useSettings';

/** The app's screens. Until a learning language is chosen, only the welcome screen is open. */
function RootStack() {
  const chosen = useSettings().learningLanguage !== null;
  return (
    // Back button shows only "<": a previous-screen label could be a route name like "(tabs)".
    <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal' }}>
      <Stack.Protected guard={!chosen}>
        <Stack.Screen name="welcome" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={chosen} redirectTo="/welcome">
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="inbox" />
        <Stack.Screen name="card/[id]/index" />
        <Stack.Screen name="folder/[id]/index" />
        <Stack.Screen name="card/new" options={{ presentation: 'modal' }} />
        <Stack.Screen name="card/[id]/edit" options={{ presentation: 'modal' }} />
        <Stack.Screen name="folder/new" options={{ presentation: 'modal' }} />
        <Stack.Screen name="folder/[id]/rename" options={{ presentation: 'modal' }} />
        <Stack.Screen name="folder/pick" options={{ presentation: 'modal' }} />
        <Stack.Screen
          name="study/session"
          options={{ presentation: 'fullScreenModal', headerShown: false }}
        />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <DatabaseGate onReady={prepareSettings}>
      <RootStack />
      <ToastHost />
      <StatusBar style="auto" />
    </DatabaseGate>
  );
}
