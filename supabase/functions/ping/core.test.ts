// ping rules (docs/api/ping.md). The rate-limit counter itself is tested against the real
// database (supabase/tests/rate_limits.test.sql); here it is a fake.
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';

import { ApiError } from '../_shared/errors.ts';
import type { Caller } from '../_shared/withAuth.ts';
import { type ConsumeRateLimit, ping, PING_LIMIT } from './core.ts';

const anonymous = { supabase: {}, isAnonymous: true } as unknown as Caller;
const allow: ConsumeRateLimit = () => Promise.resolve(true);

Deno.test('a signed-in caller gets ok, whether anonymous, and whether the Gemini key is set', async () => {
  assertEquals(await ping(anonymous, 'AIza-real-key', allow), {
    ok: true,
    anonymous: true,
    geminiConfigured: true,
  });
});

Deno.test('the Gemini key value is never part of the answer', async () => {
  const result = await ping(anonymous, 'AIza-real-key', allow);
  assertEquals(JSON.stringify(result).includes('AIza'), false);
});

Deno.test('a missing or blank Gemini key is reported as not configured', async () => {
  assertEquals((await ping(anonymous, undefined, allow)).geminiConfigured, false);
  assertEquals((await ping(anonymous, '   ', allow)).geminiConfigured, false);
});

Deno.test('a permanent (non-anonymous) user is reported as such', async () => {
  const member = { supabase: {}, isAnonymous: false } as unknown as Caller;
  assertEquals((await ping(member, 'k', allow)).anonymous, false);
});

Deno.test('over the limit: rate/limited', async () => {
  const refuse: ConsumeRateLimit = () => Promise.resolve(false);
  const error = await assertRejects(() => ping(anonymous, 'k', refuse), ApiError);
  assertEquals(error.code, 'rate/limited');
});

Deno.test('counts against the "ping" bucket with 10 calls per 60 seconds', async () => {
  const seen: unknown[] = [];
  const spy: ConsumeRateLimit = (_c, bucket, max, seconds) => {
    seen.push([bucket, max, seconds]);
    return Promise.resolve(true);
  };
  await ping(anonymous, 'k', spy);
  assertEquals(seen, [['ping', 10, 60]]);
  assertEquals(PING_LIMIT, { maxCalls: 10, windowSeconds: 60 });
});
