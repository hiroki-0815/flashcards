// The only place that talks to Gemini (REST generateContent with a JSON schema). Swapping the
// AI provider means changing this file. The API key comes from the caller (a server secret)
// and is never logged. A failure is logged with what the provider answered (status, its error
// codes, the model), never with what was sent (see logUpstream).
import { logUpstream, type UpstreamFields } from './logger.ts';

export const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export type GeminiJsonRequest = {
  apiKey: string;
  model: string;
  /** Instructions (role, rules). */
  system: string;
  /** The user's input, as data. */
  prompt: string;
  /** JSON Schema the answer must follow. */
  schema: Record<string, unknown>;
  timeoutMs?: number;
  /** Evaluation only (M4.6): the model's thinking level; unset: the model's own default. */
  thinkingLevel?: 'minimal' | 'low';
  /** Told the tokens used (Gemini's usageMetadata), when the answer says. */
  onUsage?: (usage: GeminiUsage) => void;
};

/** Tokens used by one call: the input, the answer, and thinking (if the model thinks). */
export type GeminiUsage = { inputTokens: number; outputTokens: number; thinkingTokens: number };

/** `unavailable`: try again later (overloaded, quota, timeout); `failed`: refused or unusable. */
export class GeminiError extends Error {
  constructor(
    readonly kind: 'failed' | 'unavailable',
    detail: string,
  ) {
    super(`gemini ${kind}: ${detail}`);
    this.name = 'GeminiError';
  }
}

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};

type GeminiErrorBody = {
  error?: {
    status?: unknown;
    details?: { reason?: unknown; violations?: { quotaId?: unknown; quotaMetric?: unknown }[] }[];
  };
};

/** The provider's error codes in a failed answer's body (never its message). */
async function errorCodes(response: Response): Promise<Partial<UpstreamFields>> {
  try {
    const { error } = (await response.json()) as GeminiErrorBody;
    const details = Array.isArray(error?.details) ? error.details : [];
    return {
      providerStatus: typeof error?.status === 'string' ? error.status : undefined,
      reasons: details.map((d) => d?.reason).filter((r): r is string => typeof r === 'string'),
      quotas: details
        .flatMap((d) => (Array.isArray(d?.violations) ? d.violations : []))
        .map((v) => v?.quotaId ?? v?.quotaMetric)
        .filter((q): q is string => typeof q === 'string'),
    };
  } catch {
    return {};
  }
}

/** Asks Gemini for JSON following `schema`; returns it parsed (still unchecked). */
export async function generateJson(
  request: GeminiJsonRequest,
  fetchFn: typeof fetch = fetch,
  log: (fields: UpstreamFields) => void = logUpstream,
): Promise<unknown> {
  const fail = (kind: GeminiError['kind'], detail: string, fields: Omit<UpstreamFields, 'model'>) => {
    log({ model: request.model, ...fields });
    return new GeminiError(kind, detail);
  };
  let response: Response;
  try {
    response = await fetchFn(`${GEMINI_ENDPOINT}/${request.model}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': request.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: request.system }] },
        contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseJsonSchema: request.schema,
          temperature: 0.3,
          ...(request.thinkingLevel ? { thinkingConfig: { thinkingLevel: request.thinkingLevel } } : {}),
        },
      }),
      signal: AbortSignal.timeout(request.timeoutMs ?? 20_000),
    });
  } catch {
    throw fail('unavailable', 'no response (network or timeout)', { failure: 'network' });
  }
  if (!response.ok) {
    const kind = response.status === 429 || response.status >= 500 ? 'unavailable' : 'failed';
    const codes = await errorCodes(response);
    throw fail(kind, `http ${response.status}`, { failure: 'http', httpStatus: response.status, ...codes });
  }

  let body: GeminiResponse;
  try {
    body = (await response.json()) as GeminiResponse;
  } catch {
    throw fail('failed', 'response is not JSON', { failure: 'not-json', httpStatus: response.status });
  }
  const usage = body.usageMetadata;
  if (usage && request.onUsage) {
    request.onUsage({
      inputTokens: usage.promptTokenCount ?? 0,
      outputTokens: usage.candidatesTokenCount ?? 0,
      thinkingTokens: usage.thoughtsTokenCount ?? 0,
    });
  }
  // A blocked prompt has no candidates: it ends up as an empty answer below.
  const candidate = body.candidates?.[0];
  if (candidate?.finishReason && candidate.finishReason !== 'STOP') {
    throw fail('failed', `finished: ${candidate.finishReason}`, {
      failure: 'finish',
      finishReason: candidate.finishReason,
    });
  }
  const text = candidate?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
  if (!text.trim()) throw fail('failed', 'empty answer', { failure: 'empty' });
  try {
    return JSON.parse(text);
  } catch {
    throw fail('failed', 'answer is not JSON', { failure: 'not-json' });
  }
}
