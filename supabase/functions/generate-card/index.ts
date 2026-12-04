// Edge Function `generate-card` (spec: docs/api/generate-card.md). Handler only: rules are in
// core.ts, the Gemini call in _shared/gemini.ts.
import { ApiError } from '../_shared/errors.ts';
import { generateJson } from '../_shared/gemini.ts';
import { withAuth } from '../_shared/withAuth.ts';
import { consumeWithDatabase } from '../ping/core.ts';
import { generateCard } from './core.ts';

Deno.serve(
  withAuth('generate-card', async (req, caller) => {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      throw new ApiError('request/invalid');
    }
    const suggestion = await generateCard(caller, body, {
      apiKey: Deno.env.get('GEMINI_API_KEY'),
      consume: consumeWithDatabase,
      generate: (request) => generateJson(request),
    });
    return Response.json(suggestion);
  }),
);
