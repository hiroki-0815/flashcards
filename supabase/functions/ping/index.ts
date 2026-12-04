// Edge Function `ping` (spec: docs/api/ping.md). Handler only: rules are in core.ts.
import { withAuth } from '../_shared/withAuth.ts';
import { ping } from './core.ts';

Deno.serve(
  withAuth('ping', async (_req, caller) =>
    Response.json(await ping(caller, Deno.env.get('GEMINI_API_KEY'))),
  ),
);
