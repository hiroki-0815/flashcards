// The live evaluation's access (M4.6): only a request holding the server's secret may name
// another model or thinking level (from fixed lists) or the variant under evaluation; anything
// else is served as in production. Requirements: production model, thinking and prompt for every
// app request; no secret set, a short one, or a wrong token: nothing changes.
import { assertEquals } from 'jsr:@std/assert@1';

import { EVAL_HEADER, EVAL_MODEL_HEADER, EVAL_THINKING_HEADER, EVAL_VARIANT_HEADER, evaluationOf } from './evaluation.ts';

const SECRET = 's'.repeat(40);
const headers = (h: Record<string, string>) => new Headers(h);
const PRODUCTION = { authorized: false, model: null, variant: null, thinking: null };

Deno.test('the secret, a listed model, thinking level and the variant: served as asked', () => {
  assertEquals(
    evaluationOf(
      headers({
        [EVAL_HEADER]: SECRET,
        [EVAL_MODEL_HEADER]: 'gemini-3.5-flash',
        [EVAL_VARIANT_HEADER]: 'rich',
        [EVAL_THINKING_HEADER]: 'minimal',
      }),
      SECRET,
    ),
    { authorized: true, model: 'gemini-3.5-flash', variant: 'rich', thinking: 'minimal' },
  );
  assertEquals(
    evaluationOf(headers({ [EVAL_HEADER]: SECRET, [EVAL_MODEL_HEADER]: 'gemini-3.6-flash' }), SECRET).model,
    'gemini-3.6-flash',
  );
});

Deno.test('without the secret, the headers change nothing (production model, thinking and prompt)', () => {
  const asked = {
    [EVAL_MODEL_HEADER]: 'gemini-3.5-flash',
    [EVAL_VARIANT_HEADER]: 'rich',
    [EVAL_THINKING_HEADER]: 'minimal',
  };
  assertEquals(evaluationOf(headers(asked), SECRET), PRODUCTION);
  assertEquals(evaluationOf(headers({ ...asked, [EVAL_HEADER]: 'wrong' }), SECRET), PRODUCTION);
  assertEquals(evaluationOf(headers({ ...asked, [EVAL_HEADER]: SECRET.slice(1) }), SECRET), PRODUCTION);
  // No secret set, or one too short: never.
  assertEquals(evaluationOf(headers({ ...asked, [EVAL_HEADER]: 'x' }), undefined), PRODUCTION);
  assertEquals(evaluationOf(headers({ ...asked, [EVAL_HEADER]: 'short' }), 'short'), PRODUCTION);
});

Deno.test('a model, variant or thinking level not on the list: the production one, even with the secret', () => {
  assertEquals(
    evaluationOf(
      headers({
        [EVAL_HEADER]: SECRET,
        [EVAL_MODEL_HEADER]: 'gemini-3.5-pro',
        [EVAL_VARIANT_HEADER]: 'free',
        [EVAL_THINKING_HEADER]: 'high',
      }),
      SECRET,
    ),
    { authorized: true, model: null, variant: null, thinking: null },
  );
});
