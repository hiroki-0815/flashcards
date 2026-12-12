// Edge Function `explain-plan` (spec: docs/api/explain-plan.md). Handler only: rules are in
// core.ts, the Gemini call in _shared/gemini.ts.
import { ApiError } from '../_shared/errors.ts';
import { generateJson } from '../_shared/gemini.ts';
import { withAuth } from '../_shared/withAuth.ts';
import { consumeWithDatabase } from '../ping/core.ts';
import { evaluationOf } from '../_shared/evaluation.ts';
import { explainPlan } from './core.ts';

Deno.serve(
  withAuth('explain-plan', async (req, caller) => {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      throw new ApiError('request/invalid');
    }
    // Refusal details, another model or a variant: only for the live evaluation (the secret).
    const evaluation = evaluationOf(req.headers, Deno.env.get('EXPLAIN_EVAL_TOKEN'));
    const result = await explainPlan(caller, body, {
      apiKey: Deno.env.get('GEMINI_API_KEY'),
      diagnostics: evaluation.authorized,
      model: evaluation.model,
      variant: evaluation.variant,
      thinking: evaluation.thinking,
      consume: consumeWithDatabase,
      generate: (request) => generateJson(request),
    });
    return Response.json(result);
  }),
);
