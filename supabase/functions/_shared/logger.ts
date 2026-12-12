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

/**
 * A failed call to the AI provider (M4.6): what it answered, never what was sent. Only these
 * fields, each kept only if it is a single identifier (anything else is dropped whole), so the
 * provider's free-text message (which can repeat input), the key and the learner's words can't
 * reach the log.
 */
export type UpstreamFields = {
  /** What went wrong: "http", "network" (no answer or timeout), "finish", "empty", "not-json". */
  failure: 'http' | 'network' | 'finish' | 'empty' | 'not-json';
  model: string;
  /** The HTTP status, when the provider answered. */
  httpStatus?: number;
  /** The provider's error status ("RESOURCE_EXHAUSTED", "PERMISSION_DENIED"). */
  providerStatus?: string;
  /** The provider's error reasons ("API_KEY_INVALID", "BILLING_DISABLED"). */
  reasons?: string[];
  /** Exceeded quotas, by id ("GenerateRequestsPerDayPerProjectPerModel"). */
  quotas?: string[];
  /** Why the answer stopped ("SAFETY", "MAX_TOKENS"). */
  finishReason?: string;
};

const IDENTIFIER = /^[A-Za-z0-9_.:-]{1,80}$/;
/** The value if it is one identifier (an error code, a quota id), else nothing: text is dropped whole. */
const identifier = (value: unknown) => (typeof value === 'string' && IDENTIFIER.test(value) ? value : undefined);
const identifiers = (values: unknown) =>
  Array.isArray(values) ? values.map(identifier).filter((v): v is string => !!v).slice(0, 5) : undefined;

export function toUpstreamLine(fields: UpstreamFields): string {
  const safe: Record<string, unknown> = { fn: 'gemini', failure: identifier(fields.failure), model: identifier(fields.model) };
  if (typeof fields.httpStatus === 'number' && Number.isInteger(fields.httpStatus)) safe.httpStatus = fields.httpStatus;
  const providerStatus = identifier(fields.providerStatus);
  if (providerStatus) safe.providerStatus = providerStatus;
  const reasons = identifiers(fields.reasons);
  if (reasons?.length) safe.reasons = reasons;
  const quotas = identifiers(fields.quotas);
  if (quotas?.length) safe.quotas = quotas;
  const finishReason = identifier(fields.finishReason);
  if (finishReason) safe.finishReason = finishReason;
  return JSON.stringify(safe);
}

export function logUpstream(fields: UpstreamFields): void {
  console.error(toUpstreamLine(fields));
}
