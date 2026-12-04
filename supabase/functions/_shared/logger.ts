// Server logs. Only the fields below can be written, so tokens, user ids, request bodies,
// photos and vocabulary can never end up in a log, even by mistake.

export type LogFields = {
  /** Function name, e.g. "ping". */
  fn: string;
  status: number;
  /** ApiErrorCode, when the request failed. */
  code?: string;
  /** Time the request took, in milliseconds. */
  ms: number;
};

const ALLOWED: readonly (keyof LogFields)[] = ['fn', 'status', 'code', 'ms'];

/** Keeps only the allowed fields (also guards against extra fields passed at runtime). */
export function toLogLine(fields: LogFields): string {
  const safe: Partial<Record<keyof LogFields, unknown>> = {};
  for (const key of ALLOWED) {
    if (fields[key] !== undefined) safe[key] = fields[key];
  }
  return JSON.stringify(safe);
}

export function logRequest(fields: LogFields): void {
  console.log(toLogLine(fields));
}
