// The only place that talks to Gemini (REST generateContent with a JSON schema). Swapping the
// AI provider means changing this file. The API key comes from the caller (a server secret)
// and is never logged.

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

/** Asks Gemini for JSON following `schema`; returns it parsed (still unchecked). */
export async function generateJson(
  request: GeminiJsonRequest,
  fetchFn: typeof fetch = fetch,
): Promise<unknown> {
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
    throw new GeminiError('unavailable', 'no response (network or timeout)');
  }
  if (response.status === 429 || response.status >= 500) {
    throw new GeminiError('unavailable', `http ${response.status}`);
  }
  if (!response.ok) throw new GeminiError('failed', `http ${response.status}`);

  let body: GeminiResponse;
  try {
    body = (await response.json()) as GeminiResponse;
  } catch {
    throw new GeminiError('failed', 'response is not JSON');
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
    throw new GeminiError('failed', `finished: ${candidate.finishReason}`);
  }
  const text = candidate?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
  if (!text.trim()) throw new GeminiError('failed', 'empty answer');
  try {
    return JSON.parse(text);
  } catch {
    throw new GeminiError('failed', 'answer is not JSON');
  }
}
