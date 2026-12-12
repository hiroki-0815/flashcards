// Edge Function `interpret-goal` (spec: docs/api/interpret-goal.md). Handler only: rules are in
// core.ts, the Gemini call in _shared/gemini.ts.
import { ApiError } from '../_shared/errors.ts';
import { generateJson } from '../_shared/gemini.ts';
import { evaluationOf } from '../_shared/evaluation.ts';
import { withAuth } from '../_shared/withAuth.ts';
import { consumeWithDatabase } from '../ping/core.ts';
import { interpretGoal } from './core.ts';

Deno.serve(
  withAuth('interpret-goal', async (req, caller) => {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      throw new ApiError('request/invalid');
    }
    // Another model or thinking level only for the live evaluation (holds the server's secret).
    const evaluation = evaluationOf(req.headers, Deno.env.get('EXPLAIN_EVAL_TOKEN'));
    const result = await interpretGoal(caller, body, {
      apiKey: Deno.env.get('GEMINI_API_KEY'),
      model: evaluation.model,
      thinking: evaluation.thinking,
      consume: consumeWithDatabase,
      generate: (request) => generateJson(request),
    });
    return Response.json(result);
  }),
);
