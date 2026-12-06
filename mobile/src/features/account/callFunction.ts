// Calls an Edge Function as this device (core layer). Signs in first if needed, and turns
// every failure into an AppError the screens can translate. Spec of each function:
// docs/api/<name>.md; errors are `{ error: { code } }`.
import { FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js';

import { AppError, type AppErrorCode } from '@/lib/errors';

import { ensureCloudSession } from './cloudSignIn';

/** The parts of the Supabase client this needs (a fake in tests). */
export type FunctionCaller = {
  auth: Pick<SupabaseClient['auth'], 'getSession' | 'signInAnonymously'>;
  functions: Pick<SupabaseClient['functions'], 'invoke'>;
};

/** Server code (or HTTP status) → what the app tells the learner. */
async function appCodeFor(error: unknown): Promise<AppErrorCode> {
  // Fetch and relay errors: the request never reached the function (offline, timeout).
  if (!(error instanceof FunctionsHttpError)) return 'server/unreachable';
  const response = error.context as Response;
  let code: unknown;
  try {
    code = ((await response.clone().json()) as { error?: { code?: unknown } })?.error?.code;
  } catch {
    code = undefined; // not our JSON (e.g. the platform's own 401)
  }
  if (code === 'auth/required' || response.status === 401) return 'server/signed-out';
  if (code === 'rate/limited' || response.status === 429) return 'server/rate-limited';
  if (code === 'ai/failed' || code === 'ai/unavailable') return code;
  return 'server/failed';
}

/**
 * Calls `name` with `body` and returns its JSON. Throws AppError: `server/unreachable` when
 * the app has no Supabase settings, is offline or can't sign in; `server/timeout` when
 * `timeoutMs` passes first (sign-in included; the request is cancelled); otherwise the code
 * for the server's answer.
 */
export async function callFunction<T>(
  client: FunctionCaller | null,
  name: string,
  body?: Record<string, unknown>,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs } = options;
  if (timeoutMs === undefined) return invoke<T>(client, name, body);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new AppError('server/timeout'));
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([invoke<T>(client, name, body, controller.signal), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

async function invoke<T>(
  client: FunctionCaller | null,
  name: string,
  body: Record<string, unknown> | undefined,
  signal?: AbortSignal,
): Promise<T> {
  if (!client) throw new AppError('server/unreachable');
  if ((await ensureCloudSession(client.auth)) === 'failed') {
    throw new AppError('server/unreachable');
  }
  let result: Awaited<ReturnType<FunctionCaller['functions']['invoke']>>;
  try {
    const request = { ...(body ? { body } : {}), ...(signal ? { signal } : {}) };
    result = await client.functions.invoke(name, body || signal ? request : undefined);
  } catch {
    throw new AppError('server/unreachable');
  }
  if (result.error) throw new AppError(await appCodeFor(result.error));
  return result.data as T;
}
