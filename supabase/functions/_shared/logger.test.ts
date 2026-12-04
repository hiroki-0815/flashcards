import { assertEquals } from 'jsr:@std/assert@1';

import { type LogFields, toLogLine } from './logger.ts';

Deno.test('extra fields passed at runtime are dropped from the log line', () => {
  const fields = {
    fn: 'ping',
    status: 200,
    ms: 12,
    token: 'eyJhbGciOi...',
    term: '改札',
  } as unknown as LogFields;
  assertEquals(JSON.parse(toLogLine(fields)), { fn: 'ping', status: 200, ms: 12 });
});

Deno.test('the error code is logged when present', () => {
  assertEquals(JSON.parse(toLogLine({ fn: 'ping', status: 429, code: 'rate/limited', ms: 3 })), {
    fn: 'ping',
    status: 429,
    code: 'rate/limited',
    ms: 3,
  });
});
