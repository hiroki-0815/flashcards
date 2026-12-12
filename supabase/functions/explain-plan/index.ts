// Edge Function `explain-plan` (spec: docs/api/explain-plan.md). Handler only: rules are in
// core.ts, the Gemini call in _shared/gemini.ts.
import { ApiError } from '../_shared/errors.ts';
import { generateJson } from '../_shared/gemini.ts';
import { withAuth } from '../_shared/withAuth.ts';
import { consumeWithDatabase } from '../ping/core.ts';
import { EVAL_HEADER, explainPlan, isEvaluator } from './core.ts';

Deno.serve(
  withAuth('explain-plan', async (req, caller) => {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      throw new ApiError('request/invalid');
    }
    const result = await explainPlan(caller, body, {
      apiKey: Deno.env.get('GEMINI_API_KEY'),
      // Refusal details only for the live evaluation, which holds the server's secret.
      diagnostics: isEvaluator(req.headers.get(EVAL_HEADER), Deno.env.get('EXPLAIN_EVAL_TOKEN')),
      consume: consumeWithDatabase,
      generate: (request) => generateJson(request),
    });
    return Response.json(result);
  }),
);
