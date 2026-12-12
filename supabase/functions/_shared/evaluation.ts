// The live evaluation's access (M4.4, M4.6): requests carrying the server's evaluation secret
// (EXPLAIN_EVAL_TOKEN, at least 32 characters; unset: never; compared in constant time) may see
// refusal details and, for the model comparison, name another model or thinking level from fixed
// lists, or the explanation variant under evaluation. Every other request is served exactly as
// in production (its model, its thinking, its prompt); a header without the secret is ignored.
// Only `pnpm eval:live` sends them, the secret read from a file outside the repository.
export const EVAL_HEADER = 'x-eval-token';
export const EVAL_MODEL_HEADER = 'x-eval-model';
export const EVAL_VARIANT_HEADER = 'x-eval-variant';
export const EVAL_THINKING_HEADER = 'x-eval-thinking';
/** Models the evaluation may compare with the production one. */
export const EVAL_MODELS = ['gemini-3.5-flash', 'gemini-3.6-flash'] as const;
export const EVAL_VARIANTS = ['rich'] as const;
/** Thinking levels the comparison may set; unset: the model's own default. */
export const EVAL_THINKING = ['minimal', 'low'] as const;
const MIN_EVAL_TOKEN = 32;

export function isEvaluator(presented: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < MIN_EVAL_TOKEN || !presented) return false;
  const a = new TextEncoder().encode(presented);
  const b = new TextEncoder().encode(secret);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i];
  return diff === 0;
}

export type Evaluation = {
  /** The request holds the secret. */
  authorized: boolean;
  /** Another model from EVAL_MODELS, else null (the production model). */
  model: (typeof EVAL_MODELS)[number] | null;
  variant: (typeof EVAL_VARIANTS)[number] | null;
  thinking: (typeof EVAL_THINKING)[number] | null;
};

const PRODUCTION: Evaluation = { authorized: false, model: null, variant: null, thinking: null };

export function evaluationOf(headers: Headers, secret: string | undefined): Evaluation {
  if (!isEvaluator(headers.get(EVAL_HEADER), secret)) return PRODUCTION;
  const model = headers.get(EVAL_MODEL_HEADER);
  const variant = headers.get(EVAL_VARIANT_HEADER);
  const thinking = headers.get(EVAL_THINKING_HEADER);
  return {
    authorized: true,
    model: EVAL_MODELS.find((m) => m === model) ?? null,
    variant: EVAL_VARIANTS.find((v) => v === variant) ?? null,
    thinking: EVAL_THINKING.find((t) => t === thinking) ?? null,
  };
}
