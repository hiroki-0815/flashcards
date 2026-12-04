// Task 6.2: the device signs in to the cloud anonymously, in the background, and keeps its
// session. Supabase Auth (network) is replaced by a fake that behaves like it.
import type { Session } from '@supabase/supabase-js';

import { ensureCloudSession, type CloudAuth } from './cloudSignIn';

const session = (userId: string) => ({ user: { id: userId } }) as unknown as Session;

/** A fake Auth: a saved session (or none) and what an anonymous sign-in does. */
function fakeAuth(
  saved: Session | null,
  signIn: () => Promise<{ session: Session | null; error: Error | null }> = async () => ({
    session: session('new-user'),
    error: null,
  }),
) {
  let created = 0;
  const auth = {
    getSession: async () => ({ data: { session: saved }, error: null }),
    signInAnonymously: async () => {
      created++;
      const { session: s, error } = await signIn();
      if (s) saved = s;
      return { data: { session: s, user: s?.user ?? null }, error };
    },
  } as unknown as CloudAuth;
  return { auth, created: () => created };
}

test('a device with no session signs in anonymously', async () => {
  const fake = fakeAuth(null);
  expect(await ensureCloudSession(fake.auth)).toBe('created');
  expect(fake.created()).toBe(1);
});

test('a saved session is kept: no new anonymous user is ever created over it', async () => {
  const fake = fakeAuth(session('learner'));
  expect(await ensureCloudSession(fake.auth)).toBe('signed-in');
  expect(fake.created()).toBe(0);
});

test('after signing in, later launches reuse that session', async () => {
  const fake = fakeAuth(null);
  await ensureCloudSession(fake.auth);
  expect(await ensureCloudSession(fake.auth)).toBe('signed-in');
  expect(fake.created()).toBe(1);
});

test('two calls at the same time (launch + coming back) create only one user', async () => {
  let finish!: () => void;
  const slow = new Promise<void>((resolve) => (finish = resolve));
  const fake = fakeAuth(null, async () => {
    await slow;
    return { session: session('new-user'), error: null };
  });
  const first = ensureCloudSession(fake.auth);
  const second = ensureCloudSession(fake.auth);
  finish();
  expect(await Promise.all([first, second])).toEqual(['created', 'created']);
  expect(fake.created()).toBe(1);
});

test('offline (the request throws) is reported, never thrown, and the next call tries again', async () => {
  let online = false;
  const fake = fakeAuth(null, async () => {
    if (!online) throw new TypeError('Network request failed');
    return { session: session('new-user'), error: null };
  });
  expect(await ensureCloudSession(fake.auth)).toBe('failed');
  online = true;
  expect(await ensureCloudSession(fake.auth)).toBe('created');
  expect(fake.created()).toBe(2);
});

test('a refused sign-in (e.g. anonymous sign-ins turned off, rate limit) is reported as failed', async () => {
  const fake = fakeAuth(null, async () => ({
    session: null,
    error: new Error('Anonymous sign-ins are disabled'),
  }));
  expect(await ensureCloudSession(fake.auth)).toBe('failed');
});
