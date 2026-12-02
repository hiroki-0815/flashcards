// Pure: picks the app language from the phone's preferred languages (no React, no native code).

export const SUPPORTED_LANGUAGES = ['en', 'ja'] as const;
export type AppLanguage = (typeof SUPPORTED_LANGUAGES)[number];
export const FALLBACK_LANGUAGE: AppLanguage = 'en';

const isSupported = (code: string): code is AppLanguage =>
  (SUPPORTED_LANGUAGES as readonly string[]).includes(code);

/**
 * The first supported language in the phone's preference order (iOS lists them in the
 * order set in Settings), e.g. ['fr', 'ja'] → 'ja'. Unknown or missing codes → English.
 * Accepts language codes ('ja') or full tags ('ja-JP', 'en-GB').
 */
export function resolveLanguage(preferred: readonly (string | null | undefined)[]): AppLanguage {
  for (const value of preferred) {
    const code = value?.trim().toLowerCase().split(/[-_]/)[0];
    if (code && isSupported(code)) return code;
  }
  return FALLBACK_LANGUAGE;
}
