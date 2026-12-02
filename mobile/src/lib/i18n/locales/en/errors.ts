import type { AppErrorCode } from '@/lib/errors';

/** Messages for AppError codes: every code must have one (enforced by `satisfies`). */
export const errors = {
  'card/term-empty': 'Enter a word or expression.',
  'card/example-missing-japanese': 'Each example needs a Japanese sentence.',
  'card/not-found': 'This card no longer exists.',
  'folder/not-found': 'This folder no longer exists.',
} satisfies Record<AppErrorCode, string>;
