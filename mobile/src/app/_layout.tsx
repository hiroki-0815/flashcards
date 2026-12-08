import '@/global.css';
import '@/lib/i18n';

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ToastHost } from '@/components/ui/ToastHost';
import { DatabaseGate } from '@/db/DatabaseGate';
import { useCloudSignIn } from '@/features/account/useCloudSignIn';
import { ReminderSync } from '@/features/goals/components/ReminderSync';
import { prepareSettings } from '@/features/settings/startup';
import { useSettings } from '@/features/settings/useSettings';
import { configureNotifications } from '@/lib/notifications';

configureNotifications();

/** The app's screens. Until a learning language is chosen, only the welcome screen is open. */
function RootStack() {
  const chosen = useSettings().learningLanguage !== null;
  return (
    <>
      {chosen ? <ReminderSync /> : null}
      {/* Back button shows only "<": a previous-screen label could be a route name like "(tabs)". */}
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
          <Stack.Screen name="goal" options={{ presentation: 'modal' }} />
          <Stack.Screen name="goal-details" />
          <Stack.Screen name="coach" />
          {/* Development only: forecast timings (the button is in Settings under __DEV__). */}
          <Stack.Screen name="dev-forecast" options={{ title: 'DEV: Forecast timing' }} />
          <Stack.Screen
            name="study/session"
            options={{ presentation: 'fullScreenModal', headerShown: false }}
          />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  // In the background; the app never waits for the network.
  useCloudSignIn();
  return (
    // Needed for drag gestures (reordering). A style, not a class: this third-party view isn't
    // wired up for NativeWind's className.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <DatabaseGate onReady={prepareSettings}>
        <RootStack />
        <ToastHost />
        <StatusBar style="auto" />
      </DatabaseGate>
    </GestureHandlerRootView>
  );
}
