// The error format every Edge Function returns: `{ "error": { "code": "<code>" } }`.
// The app translates the code; messages and details never leave the server.

export type ApiErrorCode =
  | 'auth/required'
  | 'rate/limited'
  | 'request/method'
  | 'request/invalid'
  | 'ai/failed'
  | 'ai/unavailable'
  | 'server/unexpected';

const STATUS: Record<ApiErrorCode, number> = {
  'auth/required': 401,
  'rate/limited': 429,
  'request/method': 405,
  'request/invalid': 400,
  'ai/failed': 502,
  'ai/unavailable': 503,
  'server/unexpected': 500,
};

/** Throw inside a handler to answer with this code (withAuth turns it into a response). */
export class ApiError extends Error {
  constructor(readonly code: ApiErrorCode) {
    super(code);
  }
}

export function statusOf(code: ApiErrorCode): number {
  return STATUS[code];
}

export function errorResponse(code: ApiErrorCode): Response {
  return Response.json({ error: { code } }, { status: STATUS[code] });
}
