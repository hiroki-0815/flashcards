// Cloud sign-in rules (core layer). The learner never sees a sign-in screen: the app signs in
// anonymously in the background so it can call Edge Functions (AI) and later back up cards.
// Everything else works offline: nothing waits for this.
import type { SupabaseClient } from '@supabase/supabase-js';

/** The part of Supabase Auth this needs (a fake in tests). */
export type CloudAuth = Pick<SupabaseClient['auth'], 'getSession' | 'signInAnonymously'>;

export type CloudSignInResult = 'signed-in' | 'created' | 'failed';

let inFlight: Promise<CloudSignInResult> | null = null;

/**
 * Makes sure the device has a cloud session. A session saved on the device is always kept
 * (never replaced by a new anonymous user, which would lose the learner's cloud identity);
 * only a device without one signs in anonymously. Calls made while one is running share it,
 * so two quick calls never create two users. Never throws: offline is normal ('failed', and
 * the next call tries again).
 */
export function ensureCloudSession(auth: CloudAuth): Promise<CloudSignInResult> {
  inFlight ??= signIn(auth).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function signIn(auth: CloudAuth): Promise<CloudSignInResult> {
  try {
    // Read from the device; no network.
    const { data } = await auth.getSession();
    if (data.session) return 'signed-in';
    const { data: created, error } = await auth.signInAnonymously();
    return !error && created.session ? 'created' : 'failed';
  } catch {
    return 'failed';
  }
}
