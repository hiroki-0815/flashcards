// Task 6.3: the app calls Edge Functions as the signed-in device and turns failures into
// codes it can translate. The network is a fake; the error objects are supabase-js's own.
import {
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
  type Session,
} from '@supabase/supabase-js';

import { isAppError, type AppErrorCode } from '@/lib/errors';

import { callFunction, type FunctionCaller } from './callFunction';

const session = { user: { id: 'u1' } } as unknown as Session;

type Invoke = FunctionCaller['functions']['invoke'];

function fakeClient({
  saved = session as Session | null,
  signInWorks = true,
  invoke = (async () => ({ data: { ok: true }, error: null })) as unknown as Invoke,
} = {}) {
  const calls: { name: string; options: unknown }[] = [];
  const client: FunctionCaller = {
    auth: {
      getSession: async () => ({ data: { session: saved }, error: null }),
      signInAnonymously: async () =>
        signInWorks
          ? { data: { session, user: session.user }, error: null }
          : { data: { session: null, user: null }, error: new Error('offline') },
    } as unknown as FunctionCaller['auth'],
    functions: {
      invoke: (async (name: string, options?: unknown) => {
        calls.push({ name, options });
        return invoke(name, options as never);
      }) as unknown as Invoke,
    },
  };
  return { client, calls };
}

const httpError = (status: number, body: unknown) =>
  ({
    data: null,
    error: new FunctionsHttpError(
      new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
    ),
  }) as never;

async function codeOf(promise: Promise<unknown>): Promise<AppErrorCode | 'no error'> {
  try {
    await promise;
    return 'no error';
  } catch (e) {
    if (isAppError(e)) return e.code;
    throw e;
  }
}

test('returns the function’s answer', async () => {
  const { client, calls } = fakeClient();
  expect(await callFunction(client, 'ping')).toEqual({ ok: true });
  expect(calls).toEqual([{ name: 'ping', options: undefined }]);
});

test('sends the body when there is one', async () => {
  const { client, calls } = fakeClient();
  await callFunction(client, 'generate-card', { term: '改札' });
  expect(calls[0].options).toEqual({ body: { term: '改札' } });
});

test('a device without a session signs in first, then calls', async () => {
  const { client, calls } = fakeClient({ saved: null });
  expect(await callFunction(client, 'ping')).toEqual({ ok: true });
  expect(calls).toHaveLength(1);
});

test('no Supabase settings (no client): server/unreachable', async () => {
  expect(await codeOf(callFunction(null, 'ping'))).toBe('server/unreachable');
});

test('signing in fails (offline): server/unreachable, and the function is not called', async () => {
  const { client, calls } = fakeClient({ saved: null, signInWorks: false });
  expect(await codeOf(callFunction(client, 'ping'))).toBe('server/unreachable');
  expect(calls).toHaveLength(0);
});

test.each([
  ['the network request fails', { data: null, error: new FunctionsFetchError(new TypeError('x')) }],
  ['the relay cannot reach the function', { data: null, error: new FunctionsRelayError({}) }],
])('%s: server/unreachable', async (_case, answer) => {
  const { client } = fakeClient({ invoke: (async () => answer) as unknown as Invoke });
  expect(await codeOf(callFunction(client, 'ping'))).toBe('server/unreachable');
});

test('invoke itself throwing is server/unreachable, not a crash', async () => {
  const { client } = fakeClient({
    invoke: (async () => {
      throw new TypeError('Network request failed');
    }) as unknown as Invoke,
  });
  expect(await codeOf(callFunction(client, 'ping'))).toBe('server/unreachable');
});

test.each([
  [401, { error: { code: 'auth/required' } }, 'server/signed-out'],
  [401, { code: 'UNAUTHORIZED_JWT', message: 'Invalid JWT' }, 'server/signed-out'],
  [429, { error: { code: 'rate/limited' } }, 'server/rate-limited'],
  [500, { error: { code: 'server/unexpected' } }, 'server/failed'],
  [405, { error: { code: 'request/method' } }, 'server/failed'],
  [502, '<html>Bad gateway</html>', 'server/failed'],
  [502, { error: { code: 'ai/failed' } }, 'ai/failed'],
  [503, { error: { code: 'ai/unavailable' } }, 'ai/unavailable'],
  [503, 'Service Unavailable', 'server/failed'],
  [400, { error: { code: 'request/invalid' } }, 'server/failed'],
] as const)('a %i answer %j becomes %s', async (status, body, expected) => {
  const { client } = fakeClient({
    invoke: (async () => httpError(status, body)) as unknown as Invoke,
  });
  expect(await codeOf(callFunction(client, 'ping'))).toBe(expected);
});

describe('with a time limit (timeoutMs)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const never = (() => new Promise(() => {})) as unknown as Invoke;

  test('no answer in time: server/timeout, not before, and the request is cancelled', async () => {
    const { client, calls } = fakeClient({ invoke: never });
    let settled = false;
    const code = codeOf(
      callFunction(client, 'interpret-goal', { text: 'x' }, { timeoutMs: 15_000 }),
    );
    void code.then(() => (settled = true));
    await jest.advanceTimersByTimeAsync(14_999);
    expect(settled).toBe(false);
    const { signal } = calls[0].options as { signal: AbortSignal };
    expect(signal.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(await code).toBe('server/timeout');
    expect(signal.aborted).toBe(true);
  });

  test('an answer in time is returned; the body goes with the cancel signal', async () => {
    const { client, calls } = fakeClient();
    expect(
      await callFunction(client, 'interpret-goal', { text: 'x' }, { timeoutMs: 15_000 }),
    ).toEqual({ ok: true });
    expect(calls[0].options).toEqual({ body: { text: 'x' }, signal: expect.any(AbortSignal) });
    expect(jest.getTimerCount()).toBe(0); // the timer is cleared
  });

  test('a failure in time keeps its own code', async () => {
    const { client } = fakeClient({
      invoke: (async () => httpError(429, 'x')) as unknown as Invoke,
    });
    expect(await codeOf(callFunction(client, 'ping', undefined, { timeoutMs: 15_000 }))).toBe(
      'server/rate-limited',
    );
  });

  test('a sign-in that never finishes times out too', async () => {
    const { client } = fakeClient({ saved: null });
    client.auth.signInAnonymously = (() => new Promise(() => {})) as never;
    const code = codeOf(callFunction(client, 'ping', undefined, { timeoutMs: 15_000 }));
    await jest.advanceTimersByTimeAsync(15_000);
    expect(await code).toBe('server/timeout');
  });
});
