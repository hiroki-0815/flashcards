import type { LearningLanguage } from '@/db/schema';

import { useSettings } from './useSettings';

/**
 * The language being learned, which picks the library shown everywhere. Always set inside
 * the app (the welcome screen guards every other screen); 'ja' only as a type-level fallback.
 */
export function useLearningLanguage(): LearningLanguage {
  return useSettings().learningLanguage ?? 'ja';
}
