// Task 6.3: only signed-in users reach a function; failures use the standard error body.
// Token verification (network) is a fake here; the real one is checked against the cloud.
import { assertEquals } from 'jsr:@std/assert@1';

import { ApiError } from './errors.ts';
import { bearerToken, type Caller, type VerifyToken, withAuth } from './withAuth.ts';

const caller = { supabase: {}, isAnonymous: true } as unknown as Caller;
/** Accepts exactly the token "good". */
const verify: VerifyToken = (token) => Promise.resolve(token === 'good' ? caller : null);
const ok = () => Promise.resolve(Response.json({ ok: true }));

const post = (headers: Record<string, string> = {}) =>
  new Request('http://localhost/functions/v1/ping', { method: 'POST', headers });

async function body(res: Response) {
  return { status: res.status, json: await res.json() };
}

// Keep the request log line out of the test output.
const quiet = <T>(fn: () => Promise<T>) => async () => {
  const log = console.log;
  const error = console.error;
  console.log = () => {};
  console.error = () => {};
  try {
    await fn();
  } finally {
    console.log = log;
    console.error = error;
  }
};

Deno.test('a signed-in caller reaches the handler', quiet(async () => {
  const res = await withAuth('ping', ok, verify)(post({ Authorization: 'Bearer good' }));
  assertEquals(await body(res), { status: 200, json: { ok: true } });
}));

Deno.test('no Authorization header: 401 auth/required', quiet(async () => {
  const res = await withAuth('ping', ok, verify)(post());
  assertEquals(await body(res), { status: 401, json: { error: { code: 'auth/required' } } });
}));

Deno.test('an invalid or expired token: 401 auth/required, handler not run', quiet(async () => {
  let ran = false;
  const handler = () => {
    ran = true;
    return ok();
  };
  const res = await withAuth('ping', handler, verify)(post({ Authorization: 'Bearer bad' }));
  assertEquals(res.status, 401);
  assertEquals(ran, false);
}));

Deno.test('a token that is not a Bearer token: 401', quiet(async () => {
  const res = await withAuth('ping', ok, verify)(post({ Authorization: 'Basic good' }));
  assertEquals(res.status, 401);
}));

Deno.test('a GET is refused with 405 request/method', quiet(async () => {
  const req = new Request('http://localhost/x', { headers: { Authorization: 'Bearer good' } });
  const res = await withAuth('ping', ok, verify)(req);
  assertEquals(await body(res), { status: 405, json: { error: { code: 'request/method' } } });
}));

Deno.test('an ApiError thrown by the handler becomes its status and code', quiet(async () => {
  const handler = () => Promise.reject(new ApiError('rate/limited'));
  const res = await withAuth('ping', handler, verify)(post({ Authorization: 'Bearer good' }));
  assertEquals(await body(res), { status: 429, json: { error: { code: 'rate/limited' } } });
}));

Deno.test('any other error becomes 500 server/unexpected without its message', quiet(async () => {
  const handler = () => Promise.reject(new Error('改札 failed for user 1234'));
  const res = await withAuth('ping', handler, verify)(post({ Authorization: 'Bearer good' }));
  const { status, json } = await body(res);
  assertEquals(status, 500);
  assertEquals(json, { error: { code: 'server/unexpected' } });
}));

Deno.test('a verification failure (e.g. Auth unreachable) is a 500, not a crash', quiet(async () => {
  const failing: VerifyToken = () => Promise.reject(new TypeError('fetch failed'));
  const res = await withAuth('ping', ok, failing)(post({ Authorization: 'Bearer good' }));
  assertEquals(res.status, 500);
}));

Deno.test('the log line has only function, status, code and duration: never the token', async () => {
  const lines: string[] = [];
  const log = console.log;
  console.log = (line: string) => lines.push(line);
  try {
    await withAuth('ping', ok, verify)(post({ Authorization: 'Bearer good' }));
    await withAuth('ping', ok, verify)(post({ Authorization: 'Bearer secret-token-xyz' }));
  } finally {
    console.log = log;
  }
  assertEquals(lines.length, 2);
  const [first, second] = lines.map((l) => JSON.parse(l));
  assertEquals(Object.keys(first).sort(), ['fn', 'ms', 'status']);
  assertEquals({ fn: second.fn, status: second.status, code: second.code }, {
    fn: 'ping',
    status: 401,
    code: 'auth/required',
  });
  assertEquals(lines.join('').includes('secret-token-xyz'), false);
});

Deno.test('bearerToken reads "Bearer <token>" case-insensitively and nothing else', () => {
  const req = (value: string) => new Request('http://x', { headers: { Authorization: value } });
  assertEquals(bearerToken(req('Bearer abc')), 'abc');
  assertEquals(bearerToken(req('bearer abc')), 'abc');
  assertEquals(bearerToken(req('Bearer')), null);
  assertEquals(bearerToken(req('Bearer a b')), null);
  assertEquals(bearerToken(new Request('http://x')), null);
});
