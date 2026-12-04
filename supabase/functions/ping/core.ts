// ping: proves the app reaches the backend as a signed-in device (spec: docs/api/ping.md).
import { ApiError } from '../_shared/errors.ts';
import type { Caller } from '../_shared/withAuth.ts';

export const PING_LIMIT = { maxCalls: 10, windowSeconds: 60 };

export type PingResult = { ok: true; anonymous: boolean; geminiConfigured: boolean };

/** Counts one call for the caller; false = over the limit. */
export type ConsumeRateLimit = (
  caller: Caller,
  bucket: string,
  maxCalls: number,
  windowSeconds: number,
) => Promise<boolean>;

export const consumeWithDatabase: ConsumeRateLimit = async (caller, bucket, maxCalls, windowSeconds) => {
  const { data, error } = await caller.supabase.rpc('consume_rate_limit', {
    p_bucket: bucket,
    p_max_calls: maxCalls,
    p_window_seconds: windowSeconds,
  });
  if (error) throw new Error('rate limit check failed');
  return data === true;
};

export async function ping(
  caller: Caller,
  geminiKey: string | undefined,
  consume: ConsumeRateLimit = consumeWithDatabase,
): Promise<PingResult> {
  if (!(await consume(caller, 'ping', PING_LIMIT.maxCalls, PING_LIMIT.windowSeconds))) {
    throw new ApiError('rate/limited');
  }
  // Only whether the key exists; its value never leaves this process.
  return { ok: true, anonymous: caller.isAnonymous, geminiConfigured: !!geminiKey?.trim() };
}
