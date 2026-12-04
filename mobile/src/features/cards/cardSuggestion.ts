// AI suggestions for a card (Task 7.2): calls the `generate-card` Edge Function
// (docs/api/generate-card.md). The server checks the answer; the form decides what to use.
import { callFunction, type FunctionCaller } from '@/features/account/callFunction';
import type { LearningLanguage } from '@/lib/languages';

/** What `generate-card` answers. */
export type CardSuggestion = {
  reading: string | null;
  meaning: string;
  /** `reading`: the sentence in hiragana (Japanese), or null. Older answers may lack it. */
  examples: { sentence: string; translation: string; reading?: string | null }[];
  nuance: string | null;
};

/** Asks the server for a suggestion. Throws AppError (offline, limits, AI trouble). */
export function requestCardSuggestion(
  client: FunctionCaller | null,
  input: { term: string; language: LearningLanguage; reading?: string },
): Promise<CardSuggestion> {
  const reading = input.reading?.trim();
  return callFunction<CardSuggestion>(client, 'generate-card', {
    term: input.term.trim(),
    language: input.language,
    ...(reading ? { reading } : {}),
  });
}
