// Wraps an Edge Function handler: only signed-in users (anonymous ones included) get through.
// The token is verified against the project's public signing keys (supabase-js getClaims).
// Every request gets one log line; every failure the standard error body.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';

import { ApiError, errorResponse } from './errors.ts';
import { logRequest } from './logger.ts';

export type Caller = {
  /** A client that acts as the caller: Row Level Security and auth.uid() apply. */
  supabase: SupabaseClient;
  isAnonymous: boolean;
};

export type Handler = (req: Request, caller: Caller) => Promise<Response>;

/** Checks a bearer token; returns the caller, or null when it is not a signed-in user. */
export type VerifyToken = (token: string) => Promise<Caller | null>;

/** The publishable key: hosted projects provide a JSON map, the local CLI a single value. */
function publishableKey(): string {
  const keys = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  if (keys) return (JSON.parse(keys) as Record<string, string>)['default'];
  const key = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY');
  if (!key) throw new Error('No publishable key in the environment');
  return key;
}

export const verifyWithSupabase: VerifyToken = async (token) => {
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, publishableKey(), {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.getClaims(token);
  const claims = data?.claims;
  // An API key or the anon role has no user (`sub`): not a signed-in caller.
  if (error || !claims?.sub || claims.role !== 'authenticated') return null;
  return { supabase, isAnonymous: claims.is_anonymous === true };
};

/** Bearer token from the Authorization header, or null. */
export function bearerToken(req: Request): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.get('Authorization') ?? '');
  return match ? match[1] : null;
}

export function withAuth(
  fn: string,
  handler: Handler,
  verify: VerifyToken = verifyWithSupabase,
): (req: Request) => Promise<Response> {
  return async (req) => {
    const started = Date.now();
    let response: Response;
    let code: string | undefined;
    try {
      if (req.method !== 'POST') throw new ApiError('request/method');
      const token = bearerToken(req);
      const caller = token ? await verify(token) : null;
      if (!caller) throw new ApiError('auth/required');
      response = await handler(req, caller);
    } catch (error) {
      code = error instanceof ApiError ? error.code : 'server/unexpected';
      response = errorResponse(error instanceof ApiError ? error.code : 'server/unexpected');
      // Unexpected errors: the type only (a message could contain user content).
      if (!(error instanceof ApiError)) console.error(`${fn}: ${(error as Error)?.name}`);
    }
    logRequest({ fn, status: response.status, code, ms: Date.now() - started });
    return response;
  };
}

