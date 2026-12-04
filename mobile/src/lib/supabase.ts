// The app's Supabase client (Expo's guide: https://docs.expo.dev/guides/using-supabase/).
// The session is kept on the device in expo-sqlite's localStorage, so the learner stays
// signed in between launches. Only public values are used here: the URL and the publishable
// key are bundled into the app. Private keys live only in Edge Function secrets.
import 'expo-sqlite/localStorage/install';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/**
 * null when the app is built without Supabase settings (tests, CI, a fresh clone without
 * `.env`): the app works fully offline, it just never reaches the cloud.
 */
export const supabase: SupabaseClient | null =
  url && publishableKey
    ? createClient(url, publishableKey, {
        auth: {
          storage: localStorage,
          autoRefreshToken: true,
          persistSession: true,
          // Phones have no page URL to read a session from.
          detectSessionInUrl: false,
        },
      })
    : null;

// Refresh the sign-in token only while the app is on screen.
if (supabase) {
  const client = supabase;
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void client.auth.startAutoRefresh();
    else void client.auth.stopAutoRefresh();
  });
}
