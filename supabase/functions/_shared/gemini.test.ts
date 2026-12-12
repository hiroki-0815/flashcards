// The Gemini client: request shape and how every kind of answer is handled. The network is a
// fake fetch returning what the Gemini REST API returns.
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';

import { GEMINI_ENDPOINT, GeminiError, generateJson, type GeminiJsonRequest } from './gemini.ts';
import { toUpstreamLine, type UpstreamFields } from './logger.ts';

const request: GeminiJsonRequest = {
  apiKey: 'test-key',
  model: 'gemini-test',
  system: 'You write flashcards.',
  prompt: '{"term":"改札"}',
  schema: { type: 'object' },
};

const answer = (text: string, finishReason = 'STOP') =>
  Response.json({ candidates: [{ content: { parts: [{ text }] }, finishReason }] });

function fakeFetch(response: Response | (() => Promise<Response>)) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return typeof response === 'function' ? response() : Promise.resolve(response);
  }) as unknown as typeof fetch;
  return { fn, calls };
}

async function kindOf(promise: Promise<unknown>) {
  const error = await assertRejects(() => promise, GeminiError);
  return error.kind;
}

Deno.test('sends the model, key header, instructions, input and JSON schema', async () => {
  const { fn, calls } = fakeFetch(answer('{"a":1}'));
  await generateJson(request, fn);
  assertEquals(calls[0].url, `${GEMINI_ENDPOINT}/gemini-test:generateContent`);
  const headers = calls[0].init.headers as Record<string, string>;
  assertEquals(headers['x-goog-api-key'], 'test-key');
  const body = JSON.parse(calls[0].init.body as string);
  assertEquals(body.systemInstruction.parts[0].text, 'You write flashcards.');
  assertEquals(body.contents[0].parts[0].text, '{"term":"改札"}');
  assertEquals(body.generationConfig.responseMimeType, 'application/json');
  assertEquals(body.generationConfig.responseJsonSchema, { type: 'object' });
});

Deno.test('a thinking level only when asked (evaluation); otherwise the model\'s default', async () => {
  const plain = fakeFetch(answer('{"a":1}'));
  await generateJson(request, plain.fn);
  assertEquals(JSON.parse(plain.calls[0].init.body as string).generationConfig.thinkingConfig, undefined);
  const minimal = fakeFetch(answer('{"a":1}'));
  await generateJson({ ...request, thinkingLevel: 'minimal' }, minimal.fn);
  assertEquals(JSON.parse(minimal.calls[0].init.body as string).generationConfig.thinkingConfig, {
    thinkingLevel: 'minimal',
  });
});

Deno.test('the key is only in the header, never in the URL or body', async () => {
  const { fn, calls } = fakeFetch(answer('{}'));
  await generateJson(request, fn);
  assertEquals(calls[0].url.includes('test-key'), false);
  assertEquals((calls[0].init.body as string).includes('test-key'), false);
});

Deno.test('returns the parsed JSON, joining text split over several parts', async () => {
  const split = Response.json({
    candidates: [{ content: { parts: [{ text: '{"meaning":' }, { text: '"gate"}' }] }, finishReason: 'STOP' }],
  });
  assertEquals(await generateJson(request, fakeFetch(split).fn), { meaning: 'gate' });
});

Deno.test('rate limited (429) or server trouble (500, 503): unavailable', async () => {
  for (const status of [429, 500, 503]) {
    const res = new Response('{}', { status });
    assertEquals(await kindOf(generateJson(request, fakeFetch(res).fn)), 'unavailable');
  }
});

Deno.test('a network failure or timeout: unavailable', async () => {
  const { fn } = fakeFetch(() => Promise.reject(new DOMException('timed out', 'TimeoutError')));
  assertEquals(await kindOf(generateJson(request, fn)), 'unavailable');
});

Deno.test('a bad request or a bad key (400, 403): failed', async () => {
  for (const status of [400, 403]) {
    const res = new Response('{}', { status });
    assertEquals(await kindOf(generateJson(request, fakeFetch(res).fn)), 'failed');
  }
});

Deno.test('a blocked prompt (no candidates): failed', async () => {
  const blocked = Response.json({ promptFeedback: { blockReason: 'SAFETY' } });
  assertEquals(await kindOf(generateJson(request, fakeFetch(blocked).fn)), 'failed');
});

Deno.test('an answer cut off or stopped for safety is failed, even if its text parses', async () => {
  for (const reason of ['MAX_TOKENS', 'SAFETY', 'RECITATION']) {
    assertEquals(await kindOf(generateJson(request, fakeFetch(answer('{"a":1}', reason)).fn)), 'failed');
  }
});

Deno.test('an empty answer or text that is not JSON: failed', async () => {
  assertEquals(await kindOf(generateJson(request, fakeFetch(answer('  ')).fn)), 'failed');
  assertEquals(await kindOf(generateJson(request, fakeFetch(answer('Sure! Here')).fn)), 'failed');
  const html = new Response('<html>', { status: 200 });
  assertEquals(await kindOf(generateJson(request, fakeFetch(html).fn)), 'failed');
});

Deno.test('reports the tokens used, when the answer says', async () => {
  const { fn } = fakeFetch(
    Response.json({
      candidates: [{ content: { parts: [{ text: '{"a":1}' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 80, thoughtsTokenCount: 0 },
    }),
  );
  const seen: unknown[] = [];
  await generateJson({ ...request, onUsage: (u) => seen.push(u) }, fn);
  assertEquals(seen, [{ inputTokens: 1200, outputTokens: 80, thinkingTokens: 0 }]);
});


// ---- Failure logs (M4.6) -------------------------------------------------------------------
// A failed call is logged with what the provider answered (HTTP status, its error status,
// reasons and quota ids) and the model, so an outage can be diagnosed; never the key, the
// prompt, the instructions or the provider's free-text message.

/** Runs a call that fails; returns the log line it wrote (as the server would print it). */
async function loggedFailure(response: Response | (() => Promise<Response>)) {
  const lines: string[] = [];
  const log = (fields: UpstreamFields) => lines.push(toUpstreamLine(fields));
  await assertRejects(() => generateJson(request, fakeFetch(response).fn, log), GeminiError);
  assertEquals(lines.length, 1);
  return lines[0];
}

const providerError = (status: number, body: unknown) => Response.json(body, { status });

Deno.test('a refused call logs the HTTP status, provider status, reasons and model', async () => {
  const line = await loggedFailure(
    providerError(400, {
      error: {
        code: 400,
        message: 'API key expired. Please renew the API key.',
        status: 'INVALID_ARGUMENT',
        details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' }],
      },
    }),
  );
  assertEquals(JSON.parse(line), {
    fn: 'gemini',
    failure: 'http',
    model: 'gemini-test',
    httpStatus: 400,
    providerStatus: 'INVALID_ARGUMENT',
    reasons: ['API_KEY_INVALID'],
  });
});

Deno.test('an exhausted quota logs the quota ids', async () => {
  const line = await loggedFailure(
    providerError(429, {
      error: {
        status: 'RESOURCE_EXHAUSTED',
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [{ quotaMetric: 'generate_content_requests', quotaId: 'GenerateRequestsPerDayPerProjectPerModel' }],
          },
        ],
      },
    }),
  );
  assertEquals(JSON.parse(line).quotas, ['GenerateRequestsPerDayPerProjectPerModel']);
  assertEquals(JSON.parse(line).httpStatus, 429);
});

Deno.test('never logs the key, the prompt, the instructions or the provider message', async () => {
  const line = await loggedFailure(
    providerError(403, {
      error: {
        message: 'Denied for test-key: {"term":"改札"} You write flashcards.',
        status: 'PERMISSION_DENIED test-key 改札',
        details: [{ reason: 'You write flashcards. 改札 test-key' }],
      },
    }),
  );
  for (const secret of ['test-key', '改札', 'You write', 'Denied', ' ']) {
    assertEquals(line.includes(secret), false, `"${secret}" in ${line}`);
  }
});

Deno.test('a body that is not the provider error shape still logs the status', async () => {
  const line = await loggedFailure(new Response('<html>Bad gateway</html>', { status: 502 }));
  assertEquals(JSON.parse(line), { fn: 'gemini', failure: 'http', model: 'gemini-test', httpStatus: 502 });
});

Deno.test('no answer, a stopped answer, an empty or broken one: each logged with its kind', async () => {
  assertEquals(JSON.parse(await loggedFailure(() => Promise.reject(new TypeError('network')))).failure, 'network');
  assertEquals(JSON.parse(await loggedFailure(answer('{}', 'SAFETY'))), {
    fn: 'gemini',
    failure: 'finish',
    model: 'gemini-test',
    finishReason: 'SAFETY',
  });
  assertEquals(JSON.parse(await loggedFailure(answer('   '))).failure, 'empty');
  assertEquals(JSON.parse(await loggedFailure(answer('not json'))).failure, 'not-json');
});

Deno.test('a successful call logs nothing', async () => {
  const lines: string[] = [];
  await generateJson(request, fakeFetch(answer('{"a":1}')).fn, (f) => lines.push(toUpstreamLine(f)));
  assertEquals(lines, []);
});
