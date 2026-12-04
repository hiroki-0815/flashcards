import { useEffect } from 'react';
import { AppState } from 'react-native';

import { supabase } from '@/lib/supabase';

import { ensureCloudSession } from './cloudSignIn';

/**
 * Signs the device in to the cloud in the background: at launch and whenever the app comes
 * back to the screen (e.g. it was offline at launch). Screens never wait for it. Does nothing
 * when the app has no Supabase settings.
 */
export function useCloudSignIn() {
  useEffect(() => {
    if (!supabase) return;
    const auth = supabase.auth;
    void ensureCloudSession(auth);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void ensureCloudSession(auth);
    });
    return () => subscription.remove();
  }, []);
}
